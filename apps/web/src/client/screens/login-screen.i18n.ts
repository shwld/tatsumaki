export const loginScreenJa = {
  loginScreen: {
    prompt: "アカウントにサインインして続行してください。",
    login: "ログイン",
    google: "Google でログイン",
    errors: {
      notAllowed:
        "このアカウントでは登録できません。招待を受けたメールアドレスか、管理者に許可されたアドレスを使ってください。",
      unverified:
        "メールアドレスが確認されていない Google アカウントは使えません。",
      notAuthoritative:
        "Gmail か Google Workspace のアドレスの Google アカウントを使ってください。",
      notLinked:
        "このメールアドレスは別のアカウントで使われています。これまでの方法でログインしてください。",
      accountAmbiguous:
        "このメールアドレスに当たるアカウントが複数あります。運用者に連絡してください。",
      linkRequired:
        "このメールアドレスのアカウントがあります。これまでの方法でログインして、アカウント画面から Google を追加してください。追加できないときは運用者に連絡してください。",
      failed: "Google でログインできませんでした。もう一度お試しください。",
    },
    emailCode: {
      email: "メールアドレス",
      send: "ログインコードを送る",
      sent: "ログインコードをメールで送りました。5 分以内に入力してください。",
      code: "ログインコード(6 桁)",
      submit: "コードでログイン",
      restart: "メールアドレスを入力し直す",
      errors: {
        invalidEmail: "メールアドレスを確認してください。",
        rateLimited:
          "コードの送信回数が上限に達しました。しばらくしてからお試しください。",
        invalidCode: "コードが違います。",
        expired: "コードの有効期限が切れました。もう一度送ってください。",
        tooManyAttempts:
          "入力の回数が上限に達しました。コードをもう一度送ってください。",
        googleAccount:
          "このメールアドレスは Google でログインするアカウントです。Google でログインしてください。",
        failed: "ログインできませんでした。もう一度お試しください。",
      },
    },
    passwordReset: {
      title: "パスワードを忘れた場合",
      body: "Cloudflare Access のログイン画面で、OTPメール送信またはIdPのパスワード再設定導線を利用してください。",
      action: "パスワードリセットを開始する",
    },
  },
} as const;

export const loginScreenEn = {
  loginScreen: {
    prompt: "Continue to sign in to your account.",
    login: "Login",
    google: "Sign in with Google",
    errors: {
      notAllowed:
        "This account cannot sign up. Use an invited address or one your administrator allows.",
      unverified: "Google accounts without a verified email cannot be used.",
      notAuthoritative:
        "Use a Google account with a Gmail or Google Workspace address.",
      notLinked:
        "This email address belongs to another account. Sign in the way you did before.",
      accountAmbiguous:
        "Several accounts match this email address. Contact the operator.",
      linkRequired:
        "An account with this email address already exists. Sign in the way you did before and add Google from your account page. If you cannot, contact the operator.",
      failed: "Google sign-in failed. Please try again.",
    },
    emailCode: {
      email: "Email address",
      send: "Email me a sign-in code",
      sent: "We emailed you a sign-in code. Enter it within 5 minutes.",
      code: "Sign-in code (6 digits)",
      submit: "Sign in with the code",
      restart: "Use a different email address",
      errors: {
        invalidEmail: "Check the email address.",
        rateLimited: "Too many codes requested. Please try again later.",
        invalidCode: "That code is not correct.",
        expired: "The code has expired. Request a new one.",
        tooManyAttempts: "Too many attempts. Request a new code.",
        googleAccount:
          "This account signs in with Google. Use Sign in with Google.",
        failed: "Sign-in failed. Please try again.",
      },
    },
    passwordReset: {
      title: "Forgot your password?",
      body: "Use the OTP email flow or your identity provider's password reset option on the Cloudflare Access login screen.",
      action: "Start password reset",
    },
  },
} as const;
