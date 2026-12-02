# Мониторинг Kassa

Таймер каждые 10 минут проверяет HTTPS и наличие читаемого архива PostgreSQL за последние 26 часов. Штатное резервное копирование по расписанию 03:30 остаётся источником архивов. Проверка оглавления архива дополняет периодическую проверку восстановления.

На VPS установите `kassa-monitor` в `/usr/local/libexec/kassa-monitor` от имени root с правами 0755. Установите оба файла systemd из этой папки в `/etc/systemd/system` с правами 0644. Запустите `systemctl daemon-reload`, затем `systemctl enable --now kassa-monitor.timer` и `systemctl start kassa-monitor.service`.

Результат содержит время проверки и статусы сайта и бэкапа. Он доступен в `/var/lib/kassa-monitor/status`. Журнал можно открыть командой `journalctl -u kassa-monitor.service`. При сбое systemd также помечает запуск сервиса неуспешным.

Для внешних уведомлений дайте отдельному SSH-пользователю доступ только к чтению этого файла. Ключ мониторинга ограничивается параметрами `restrict,command="/usr/bin/cat /var/lib/kassa-monitor/status"` в `authorized_keys`. Кодировку и подлинность SSH-хоста проверяйте так же, как при обычном подключении к VPS.
