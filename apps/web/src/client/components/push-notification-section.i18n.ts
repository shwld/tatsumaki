export const pushNotificationSectionJa = {
  pushNotificationSection: {
    title: "ブラウザ通知",
    description:
      "判断が必要になったとき、このブラウザに通知します。タブを閉じていても届きます。",
    enable: "このブラウザに通知する",
    disable: "通知をオフにする",
    enabled: "このブラウザへの通知はオンです。",
    saving: "設定中...",
    unavailable: "このサーバーではブラウザ通知を利用できません。",
    unsupported: "このブラウザは通知に対応していません。",
    denied:
      "このサイトの通知が拒否されています。ブラウザの設定で許可してから、再読み込みしてください。",
    loadError: "ブラウザ通知の状態を読み込めませんでした。",
    saveError: "ブラウザ通知の設定に失敗しました。",
  },
} as const;

export const pushNotificationSectionEn = {
  pushNotificationSection: {
    title: "Browser notifications",
    description:
      "Notifies this browser when a decision is needed, even with the tab closed.",
    enable: "Notify this browser",
    disable: "Turn notifications off",
    enabled: "Notifications are on for this browser.",
    saving: "Saving...",
    unavailable: "This server does not offer browser notifications.",
    unsupported: "This browser does not support notifications.",
    denied:
      "Notifications are blocked for this site. Allow them in the browser settings, then reload.",
    loadError: "Could not load the browser notification status.",
    saveError: "Could not change browser notifications.",
  },
} as const;
