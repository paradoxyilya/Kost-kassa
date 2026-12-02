# Windows entry point. Use the verified SSH host key and the owner's private key.
$ErrorActionPreference = 'Stop'
$server = 'root@83.141.96.101'
$key = Join-Path $env:USERPROFILE '.ssh\kassa_vps'
$root = Split-Path $PSScriptRoot -Parent
$env:PATH = "C:\kassa-git\git\cmd;$env:PATH"
$sshOptions = @('-i', $key, '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes')
$token = [guid]::NewGuid().ToString('N')
$archive = Join-Path ([IO.Path]::GetTempPath()) "kassa-upload-$token.tar.gz"
$remoteArchive = "/root/kassa-upload-$token.tar.gz"

try {
  $revision = git -C $root rev-parse HEAD
  if ($LASTEXITCODE -ne 0 -or $revision -notmatch '^[0-9a-f]{40}$') {
    throw 'Cannot resolve the Git commit.'
  }
  git -C $root archive --format=tar.gz -o $archive $revision
  if ($LASTEXITCODE -ne 0) { throw 'Git archive failed.' }

  scp.exe @sshOptions $archive "${server}:$remoteArchive"
  if ($LASTEXITCODE -ne 0) { throw 'The archive was not uploaded.' }

  $remoteCommand = "bash -o pipefail -c 'tar -xOzf $remoteArchive deploy/kassa-release.sh | bash -s -- $remoteArchive $revision'"
  ssh.exe @sshOptions $server $remoteCommand
  if ($LASTEXITCODE -ne 0) { throw 'Release failed. Review the server output.' }
} finally {
  if (Test-Path -LiteralPath $archive) { Remove-Item -LiteralPath $archive }
}
