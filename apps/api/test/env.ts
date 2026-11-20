process.env.NODE_ENV = "test";
process.env.DATABASE_URL = process.env.TEST_DATABASE_URL ?? "postgresql://kassa:kassa@localhost:5432/kassa_test?schema=public";
process.env.APP_SECRET = "test-secret-test-secret-test-secret-test";
process.env.SMTP_URL = "smtp://127.0.0.1:2526";
process.env.MAIL_FROM = "Kassa <no-reply@kassa.test>";
// в тестах всё идёт с 127.0.0.1, поэтому лимит писем на IP поднял. сам лимит проверяю отдельно
process.env.MAIL_PER_IP_HOURLY = "1000";
