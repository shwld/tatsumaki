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
      failed: "Google でログインできませんでした。もう一度お試しください。",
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
      failed: "Google sign-in failed. Please try again.",
    },
    passwordReset: {
      title: "Forgot your password?",
      body: "Use the OTP email flow or your identity provider's password reset option on the Cloudflare Access login screen.",
      action: "Start password reset",
    },
  },
} as const;
