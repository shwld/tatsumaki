export const giftScreenJa = {
  giftScreen: {
    title: "無料プロジェクトの招待",
    description:
      "プロジェクトを1件、期限なしで無料で利用できます。プロジェクト名を入力してください。",
    submit: "無料で作成",
    reopen: "招待リンクをもう一度開いてください。",
    unavailable:
      "この招待は利用できません。取り消されたか、使用されている可能性があります。作成に失敗した直後の場合は、時間をおいて招待リンクをもう一度開いてください。",
    temporaryError:
      "現在は作成できません。時間をおいてもう一度お試しください。",
    nameInvalid: "プロジェクト名は200文字以内で入力してください",
  },
} as const;

export const giftScreenEn = {
  giftScreen: {
    title: "Free project invitation",
    description:
      "You can use one project for free with no time limit. Enter a project name.",
    submit: "Create for free",
    reopen: "Please open your invitation link again.",
    unavailable:
      "This invitation is not available. It may have been revoked or already used. If creation has just failed, wait a while and open your invitation link again.",
    temporaryError:
      "The project cannot be created right now. Please try again in a moment.",
    nameInvalid: "Project name must be 200 characters or fewer",
  },
} as const;
