import type { Locale } from "@kassa/shared";

interface Mail {
  subject: string;
  text: string;
  html: string;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

const FONT = "'Onest','Segoe UI',Roboto,Helvetica,Arial,sans-serif";
const MONO = "'JetBrains Mono','SF Mono',Consolas,Menlo,monospace";

/** Общая рамка письма: тёплый фон, белый лист, линии 1px — как в интерфейсе. */
function layout(opts: { preheader: string; body: string; footer: string }): string {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="light">
<title>Kassa</title>
</head>
<body style="margin:0;padding:0;background:#f7f6f3;">
<div style="display:none;max-height:0;overflow:hidden;opacity:0;">${esc(opts.preheader)}</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#f7f6f3;">
<tr><td align="center" style="padding:40px 16px;">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:480px;">
    <tr><td style="padding:0 4px 20px;">
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="width:20px;height:20px;background:#1f5e4b;border-radius:4px;font-size:0;line-height:0;">&nbsp;</td>
        <td style="padding-left:10px;font:600 20px/24px ${FONT};color:#1a1a18;letter-spacing:-0.01em;">Kassa</td>
      </tr></table>
    </td></tr>
    <tr><td style="background:#fdfdfb;border:1px solid #e4e1da;border-radius:10px;padding:32px;">
      ${opts.body}
    </td></tr>
    <tr><td style="padding:20px 4px 0;font:400 13px/18px ${FONT};color:#8b887f;">
      ${opts.footer}
    </td></tr>
  </table>
</td></tr>
</table>
</body>
</html>`;
}

const OTP_TEXT: Record<Locale, { subject: (c: string) => string; title: string; lead: string; ttl: (m: number) => string; ignore: string; footer: string }> = {
  ru: {
    subject: (c) => `${c} — код для входа в Kassa`,
    title: "Код для входа",
    lead: "Введите этот код на странице входа:",
    ttl: (m) => `Код действует ${m} минут и подходит только один раз.`,
    ignore: "Если вы не входили в Kassa, просто не отвечайте на это письмо — без кода в аккаунт никто не попадёт.",
    footer: "Никому не сообщайте код. Сотрудники Kassa никогда его не спрашивают.",
  },
  kk: {
    subject: (c) => `${c} — Kassa жүйесіне кіру коды`,
    title: "Кіру коды",
    lead: "Осы кодты кіру бетіне енгізіңіз:",
    ttl: (m) => `Код ${m} минут жарамды және тек бір рет қолданылады.`,
    ignore: "Егер сіз Kassa жүйесіне кірмеген болсаңыз, бұл хатқа жауап бермеңіз — кодсыз аккаунтқа ешкім кіре алмайды.",
    footer: "Кодты ешкімге айтпаңыз. Kassa қызметкерлері оны ешқашан сұрамайды.",
  },
  en: {
    subject: (c) => `${c} is your Kassa sign-in code`,
    title: "Your sign-in code",
    lead: "Enter this code on the sign-in page:",
    ttl: (m) => `The code is valid for ${m} minutes and works only once.`,
    ignore: "If you didn't try to sign in to Kassa, you can ignore this email — nobody can get in without the code.",
    footer: "Never share this code. Kassa staff will never ask for it.",
  },
};

const REGISTER_TEXT: Record<Locale, (typeof OTP_TEXT)["ru"]> = {
  ru: {
    subject: (c) => `${c} — код подтверждения регистрации в Kassa`,
    title: "Подтвердите почту",
    lead: "Чтобы закончить регистрацию компании, введите этот код:",
    ttl: (m) => `Код действует ${m} минут и подходит только один раз.`,
    ignore: "Если вы не регистрировались в Kassa, просто удалите письмо — без кода аккаунт не создастся.",
    footer: "Никому не сообщайте код. Сотрудники Kassa никогда его не спрашивают.",
  },
  kk: {
    subject: (c) => `${c} — Kassa жүйесінде тіркелуді растау коды`,
    title: "Поштаны растаңыз",
    lead: "Компанияны тіркеуді аяқтау үшін осы кодты енгізіңіз:",
    ttl: (m) => `Код ${m} минут жарамды және тек бір рет қолданылады.`,
    ignore: "Егер сіз Kassa жүйесінде тіркелмеген болсаңыз, хатты жойыңыз — кодсыз аккаунт ашылмайды.",
    footer: "Кодты ешкімге айтпаңыз. Kassa қызметкерлері оны ешқашан сұрамайды.",
  },
  en: {
    subject: (c) => `${c} is your Kassa registration code`,
    title: "Confirm your email",
    lead: "Enter this code to finish registering your company:",
    ttl: (m) => `The code is valid for ${m} minutes and works only once.`,
    ignore: "If you didn't sign up for Kassa, just delete this email — no account is created without the code.",
    footer: "Never share this code. Kassa staff will never ask for it.",
  },
};

/** Письмо на уже зарегистрированный адрес при попытке регистрации — ответ формы одинаков, адрес не раскрывается. */
export function accountExistsMail(loginUrl: string, locale: Locale): Mail {
  const t = {
    ru: { subject: "Вы уже зарегистрированы в Kassa", title: "Аккаунт уже есть", lead: "Кто-то (возможно, вы) пытался зарегистрироваться в Kassa с этой почтой. Аккаунт на неё уже создан — просто войдите.", button: "Войти в Kassa", ignore: "Если это были не вы, ничего делать не нужно: без доступа к почте в аккаунт не попасть." },
    kk: { subject: "Сіз Kassa жүйесінде тіркелгенсіз", title: "Аккаунт бар", lead: "Біреу (мүмкін, сіз) осы поштамен Kassa жүйесінде тіркелуге тырысты. Аккаунт бұрыннан бар — жай ғана кіріңіз.", button: "Kassa жүйесіне кіру", ignore: "Егер бұл сіз болмасаңыз, ештеңе істеудің қажеті жоқ." },
    en: { subject: "You already have a Kassa account", title: "Account already exists", lead: "Someone (maybe you) tried to sign up for Kassa with this email. An account already exists — just sign in.", button: "Sign in to Kassa", ignore: "If this wasn't you, no action is needed: nobody can get in without access to your email." },
  }[locale];
  const body = `
      <h1 style="margin:0 0 8px;font:600 22px/28px ${FONT};color:#1a1a18;letter-spacing:-0.01em;">${t.title}</h1>
      <p style="margin:0 0 24px;font:400 15px/22px ${FONT};color:#55534d;">${t.lead}</p>
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="background:#1f5e4b;border-radius:8px;">
          <a href="${esc(loginUrl)}" style="display:inline-block;padding:14px 24px;font:500 16px/20px ${FONT};color:#ffffff;text-decoration:none;">${t.button}</a>
        </td>
      </tr></table>
      <p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e4e1da;font:400 13px/19px ${FONT};color:#8b887f;">${t.ignore}</p>`;
  return { subject: t.subject, text: `${t.title}\n\n${t.lead}\n\n${t.button}: ${loginUrl}\n\n${t.ignore}`, html: layout({ preheader: t.lead, body, footer: "" }) };
}

const RESET_TEXT: Record<Locale, (typeof OTP_TEXT)["ru"]> = {
  ru: {
    subject: (c) => `${c} — код для смены пароля в Kassa`,
    title: "Смена пароля",
    lead: "Чтобы задать новый пароль, введите этот код на странице восстановления:",
    ttl: (m) => `Код действует ${m} минут и подходит только один раз.`,
    ignore: "Если вы не просили сменить пароль, просто удалите письмо — старый пароль продолжит работать.",
    footer: "Никому не сообщайте код. Сотрудники Kassa никогда его не спрашивают.",
  },
  kk: {
    subject: (c) => `${c} — Kassa жүйесінде құпиясөзді ауыстыру коды`,
    title: "Құпиясөзді ауыстыру",
    lead: "Жаңа құпиясөз орнату үшін осы кодты енгізіңіз:",
    ttl: (m) => `Код ${m} минут жарамды және тек бір рет қолданылады.`,
    ignore: "Егер сіз құпиясөзді ауыстыруды сұрамасаңыз, хатты жойыңыз — ескі құпиясөз жұмыс істей береді.",
    footer: "Кодты ешкімге айтпаңыз. Kassa қызметкерлері оны ешқашан сұрамайды.",
  },
  en: {
    subject: (c) => `${c} is your Kassa password reset code`,
    title: "Reset your password",
    lead: "Enter this code on the password reset page to set a new password:",
    ttl: (m) => `The code is valid for ${m} minutes and works only once.`,
    ignore: "If you didn't ask to reset your password, just delete this email — your current password keeps working.",
    footer: "Never share this code. Kassa staff will never ask for it.",
  },
};

export function otpMail(code: string, locale: Locale, ttlMin: number, purpose: "login" | "register" | "reset" = "login"): Mail {
  const t = (purpose === "register" ? REGISTER_TEXT : purpose === "reset" ? RESET_TEXT : OTP_TEXT)[locale];
  const spaced = `${code.slice(0, 3)}&nbsp;${code.slice(3)}`;
  const body = `
      <h1 style="margin:0 0 8px;font:600 22px/28px ${FONT};color:#1a1a18;letter-spacing:-0.01em;">${t.title}</h1>
      <p style="margin:0 0 24px;font:400 15px/22px ${FONT};color:#55534d;">${t.lead}</p>
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
        <td align="center" style="background:#f7f6f3;border:1px solid #e4e1da;border-radius:8px;padding:20px 12px;font:600 36px/40px ${MONO};color:#1a1a18;letter-spacing:0.12em;">${spaced}</td>
      </tr></table>
      <p style="margin:24px 0 0;font:400 15px/22px ${FONT};color:#1a1a18;">${t.ttl(ttlMin)}</p>
      <p style="margin:16px 0 0;padding-top:16px;border-top:1px solid #e4e1da;font:400 13px/19px ${FONT};color:#8b887f;">${t.ignore}</p>`;
  return {
    subject: t.subject(code),
    text: `${t.title}: ${code}\n\n${t.ttl(ttlMin)}\n\n${t.ignore}`,
    html: layout({ preheader: `${t.title}: ${code}. ${t.ttl(ttlMin)}`, body, footer: t.footer }),
  };
}

const INVITE_TEXT: Record<Locale, { subject: (o: string) => string; title: (o: string) => string; lead: (i: string, r: string) => string; button: string; how: string; footer: string }> = {
  ru: {
    subject: (o) => `Вас пригласили в «${o}» в Kassa`,
    title: (o) => `Приглашение в «${o}»`,
    lead: (i, r) => `${i} добавил вас в команду. Ваша роль — ${r}.`,
    button: "Войти в Kassa",
    how: "Пароль не нужен: введите эту почту на странице входа, и мы пришлём код.",
    footer: "Если вы не знаете эту компанию, просто не отвечайте на письмо.",
  },
  kk: {
    subject: (o) => `Сізді Kassa жүйесіндегі «${o}» компаниясына шақырды`,
    title: (o) => `«${o}» компаниясына шақыру`,
    lead: (i, r) => `${i} сізді командаға қосты. Сіздің рөліңіз — ${r}.`,
    button: "Kassa жүйесіне кіру",
    how: "Құпиясөз қажет емес: кіру бетінде осы поштаны енгізіңіз, біз код жібереміз.",
    footer: "Егер бұл компанияны білмесеңіз, хатқа жауап бермеңіз.",
  },
  en: {
    subject: (o) => `You've been invited to ${o} on Kassa`,
    title: (o) => `Invitation to ${o}`,
    lead: (i, r) => `${i} added you to the team. Your role is ${r}.`,
    button: "Sign in to Kassa",
    how: "No password needed: enter this email on the sign-in page and we'll send you a code.",
    footer: "If you don't recognise this company, you can ignore this email.",
  },
};

export function inviteMail(opts: { organization: string; inviter: string; role: string; loginUrl: string; locale: Locale }): Mail {
  const t = INVITE_TEXT[opts.locale];
  const org = esc(opts.organization);
  const body = `
      <h1 style="margin:0 0 8px;font:600 22px/28px ${FONT};color:#1a1a18;letter-spacing:-0.01em;">${t.title(org)}</h1>
      <p style="margin:0 0 24px;font:400 15px/22px ${FONT};color:#55534d;">${t.lead(esc(opts.inviter), esc(opts.role))}</p>
      <table role="presentation" cellpadding="0" cellspacing="0"><tr>
        <td style="background:#1f5e4b;border-radius:8px;">
          <a href="${esc(opts.loginUrl)}" style="display:inline-block;padding:14px 24px;font:500 16px/20px ${FONT};color:#ffffff;text-decoration:none;">${t.button}</a>
        </td>
      </tr></table>
      <p style="margin:24px 0 0;padding-top:16px;border-top:1px solid #e4e1da;font:400 13px/19px ${FONT};color:#8b887f;">${t.how}</p>`;
  return {
    subject: t.subject(opts.organization),
    text: `${t.title(opts.organization)}\n\n${t.lead(opts.inviter, opts.role)}\n\n${t.button}: ${opts.loginUrl}\n\n${t.how}`,
    html: layout({ preheader: t.lead(opts.inviter, opts.role), body, footer: t.footer }),
  };
}
