# Read-only deployment checks. -IP pins routing while preserving hostname and TLS validation.
param(
  [string]$HostName = 'kassa-kz.site',
  [string]$IP = ''
)

$ErrorActionPreference = 'Stop'
$failed = 0

function Read-Headers([string]$Path, [string]$Scheme = 'https') {
  $port = if ($Scheme -eq 'https') { 443 } else { 80 }
  $options = @('--silent', '--show-error', '--max-time', '15', '--dump-header', '-', '--output', 'NUL')
  if ($IP) { $options += @('--resolve', "${HostName}:${port}:${IP}") }
  $lines = & curl.exe @options "${Scheme}://${HostName}${Path}"
  if ($LASTEXITCODE -ne 0) { throw "Request failed: ${Scheme}://${HostName}${Path}" }

  $headers = @{}
  $status = 0
  foreach ($line in $lines) {
    if ($line -match '^HTTP/\S+ (\d{3})') {
      $status = [int]$Matches[1]
      $headers = @{}
    } elseif ($line -match '^([^:]+):\s*(.*)$') {
      $headers[$Matches[1]] = $Matches[2]
    }
  }
  return @{ Status = $status; Headers = $headers }
}

function Check([string]$Name, [bool]$Ok) {
  if ($Ok) { Write-Host "PASS  $Name" }
  else { Write-Host "FAIL  $Name"; $script:failed++ }
}

$plain = Read-Headers '/'
# Fetch the plaintext endpoint separately and keep redirects disabled.
$redirect = Read-Headers '/' 'http'
Check 'HTTP redirects to HTTPS' ($redirect.Status -in 301,308 -and $redirect.Headers['Location'] -eq "https://$HostName/")
Check 'Landing page returns 200' ($plain.Status -eq 200)

$login = Read-Headers '/login'
Check 'Login page returns 200' ($login.Status -eq 200)
foreach ($name in @('Content-Security-Policy','X-Content-Type-Options','X-Frame-Options','Referrer-Policy','Strict-Transport-Security','Permissions-Policy')) {
  Check "Login has $name" ([bool]$login.Headers[$name])
}
Check 'No framework banner on login' (-not $login.Headers['X-Powered-By'])
Check 'No version in Server header' ($login.Headers['Server'] -notmatch '\d+\.\d+')

foreach ($path in @('/api/docs','/api/docs/openapi.json','/api/docs/openapi.yaml')) {
  $response = Read-Headers $path
  Check "$path requires credentials or is disabled (HTTP $($response.Status))" ($response.Status -in 401,404)
}

foreach ($path in @('/api/products','/api/admin/users')) {
  $response = Read-Headers $path
  Check "$path requires authentication (HTTP $($response.Status))" ($response.Status -eq 401)
}

Check 'Development mailbox API is disabled' ((Read-Headers '/api/dev/mail').Status -eq 404)
Check 'API health returns 200' ((Read-Headers '/api/health').Status -eq 200)
Check 'robots.txt returns 200' ((Read-Headers '/robots.txt').Status -eq 200)
Check 'sitemap.xml returns 200' ((Read-Headers '/sitemap.xml').Status -eq 200)

if ($failed -gt 0) { exit 1 }
