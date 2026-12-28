import { Button } from "./ui/button";
import { useEffect, useState, useRef, type ReactNode } from "react";
import { Bell, Bot } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
import { HeaderToolbarContext } from "./header-toolbar";
import {
  ProjectNameScope,
  useProjectName,
} from "../contexts/project-name-context";
import { ProjectNav } from "./project-nav";
import { TatsumakiLogo } from "./tatsumaki-logo";
import { useScrollHeader } from "../hooks/use-scroll-header";
import type { Notification } from "../types/notification";
import {
  myNotificationsReadApiPath,
  myNotificationsApiPath,
  projectHistoryPath,
  projectInvitationAcceptPath,
  projectStoryEditPath,
} from "../lib/story-routes";
import { useCurrentUser } from "../hooks/use-current-user";
import { SUPPORTED_LANGUAGES, type SupportedLanguage } from "../i18n/config";
import { useTheme } from "../hooks/use-theme";
import { Avatar } from "./avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "./ui/dropdown-menu";
import { Popover, PopoverContent, PopoverTrigger } from "./ui/popover";
import { LoadingSkeleton, SkeletonList } from "./loading-skeleton";

type LayoutProps = {
  children: ReactNode;
};

function i18nLanguageToLocale(language: string): string {
  if (language === "en") return "en-US";
  return "ja-JP";
}

function dateTimeFormatter(language: string): Intl.DateTimeFormat {
  return new Intl.DateTimeFormat(i18nLanguageToLocale(language), {
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function notificationKindLabel(
  kind: Notification["kind"],
  t: (key: string) => string,
): string {
  switch (kind) {
    case "status_changed":
      return t("layout.notifications.kind.statusChanged");
    case "estimate_changed":
      return t("layout.notifications.kind.estimateChanged");
    case "comment_added":
      return t("layout.notifications.kind.commentAdded");
    case "mention":
      return t("layout.notifications.kind.mention");
    case "member_invitation":
      return t("layout.notifications.kind.memberInvitation");
    case "story_activity":
      return t("layout.notifications.kind.storyActivity");
    case "decision_requested":
      return t("layout.notifications.kind.decisionRequested");
  }
}

function resolveNotificationPath(notification: Notification): string | null {
  const projectId = notification.projectId;
  if (
    notification.kind === "member_invitation" &&
    notification.invitationId &&
    notification.invitationId.length > 0
  ) {
    return projectInvitationAcceptPath(projectId, notification.invitationId);
  }
  if (notification.storyId && notification.storyId.length > 0) {
    return projectStoryEditPath(projectId, notification.storyId);
  }
  return null;
}

export function Layout({ children }: LayoutProps) {
  return (
    <ProjectNameScope>
      <LayoutContent>{children}</LayoutContent>
    </ProjectNameScope>
  );
}

function LayoutContent({ children }: LayoutProps) {
  const { t, i18n } = useTranslation();
  const { pathname } = useLocation();
  const { projectId } = useProjectName();
  const [toolbarHost, setToolbarHost] = useState<HTMLDivElement | null>(null);
  const headerRef = useRef<HTMLElement>(null);
  const [accountOpen, setAccountOpen] = useState(false);
  const formatter = dateTimeFormatter(i18n.language);
  const { user, isLoading } = useCurrentUser();
  const [notificationOpen, setNotificationOpen] = useState(false);
  const [notifications, setNotifications] = useState<Notification[]>([]);
  const [isLoadingNotifications, setIsLoadingNotifications] = useState(false);
  const [notificationError, setNotificationError] = useState<
    "loadError" | null
  >(null);
  const { mode, setMode } = useTheme();
  const { hidden, onScrollCapture, reveal } = useScrollHeader({
    headerRef,
    pinned: notificationOpen || accountOpen,
    routeKey: pathname,
  });

  useEffect(() => {
    if (!notificationOpen || !user) {
      return;
    }

    let ignore = false;

    const load = async () => {
      setIsLoadingNotifications(true);
      setNotificationError(null);

      try {
        const response = await fetch(myNotificationsApiPath({ limit: 50 }));
        if (!response.ok) {
          throw new Error("loadError");
        }
        const data = (await response.json()) as {
          notifications: Notification[];
          page: {
            nextCursor: string | null;
            hasNext: boolean;
          };
        };
        if (!ignore) {
          setNotifications(data.notifications);
        }

        if (data.notifications.length > 0) {
          await fetch(myNotificationsReadApiPath(), {
            method: "POST",
            headers: {
              "content-type": "application/json",
            },
            body: JSON.stringify({
              notificationIds: data.notifications.map(
                (notification) => notification.id,
              ),
            }),
          });
        }
      } catch {
        if (!ignore) {
          setNotificationError("loadError");
          setNotifications([]);
        }
      } finally {
        if (!ignore) {
          setIsLoadingNotifications(false);
        }
      }
    };

    load();

    return () => {
      ignore = true;
    };
  }, [notificationOpen, user]);

  return (
    <HeaderToolbarContext.Provider value={toolbarHost}>
      <div
        onScrollCapture={onScrollCapture}
        onFocusCapture={(event) => {
          if (headerRef.current?.contains(event.target)) reveal();
        }}
        className="flex h-dvh min-h-dvh flex-col bg-[var(--color-bg)] text-[var(--color-text)] transition-colors"
      >
        <div
          data-testid="app-header-container"
          data-hidden={hidden}
          className={`shrink-0 overflow-hidden transition-[height] duration-200 motion-reduce:transition-none ${hidden ? "h-0" : "h-[var(--app-header-height,48px)]"}`}
        >
          <header
            ref={headerRef}
            onFocusCapture={reveal}
            data-testid="app-header"
            className={`border-b border-[var(--color-border)] bg-[var(--color-surface)] px-3 py-2 [@media(any-pointer:coarse)]:py-[6px] transition-transform duration-200 motion-reduce:transition-none ${hidden ? "-translate-y-full" : "translate-y-0"}`}
          >
            <div className="flex min-w-0 items-center gap-3">
              <Link
                to="/projects"
                className="ui-button ui-button--ghost ui-button--icon ui-focus shrink-0"
                aria-label={t("app.name")}
              >
                <TatsumakiLogo className="size-5" />
              </Link>
              <Link
                to="/agent-dashboard"
                aria-current={
                  pathname === "/agent-dashboard" ? "page" : undefined
                }
                title={t("layout.agentDashboard")}
                className="ui-link ui-nav-link ui-focus ui-hit-target inline-flex shrink-0 items-center justify-center rounded-sm px-1 text-sm outline-offset-[-2px]"
              >
                <Bot className="size-4 xl:hidden" aria-hidden="true" />
                <span className="sr-only xl:not-sr-only">
                  {t("layout.agentDashboard")}
                </span>
              </Link>
              <ProjectNav />
              <div ref={setToolbarHost} className="min-w-max flex-1" />
              {!isLoading && user ? (
                <div className="relative ml-auto flex shrink-0 items-center gap-2">
                  <Popover
                    open={notificationOpen}
                    onOpenChange={(open) => setNotificationOpen(open)}
                  >
                    <PopoverTrigger asChild>
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon"
                        aria-expanded={notificationOpen}
                        aria-controls="notification-panel"
                        aria-label={t("layout.notifications.label")}
                      >
                        <Bell className="h-4 w-4" aria-hidden="true" />
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent
                      id="notification-panel"
                      role="dialog"
                      aria-modal="true"
                      aria-label={t("layout.notifications.label")}
                      align="end"
                      collisionPadding={8}
                      className="flex max-h-[var(--radix-popover-content-available-height)] w-80 max-w-[90vw] flex-col"
                    >
                      <header className="mb-2 flex items-center justify-between">
                        <h2 className="text-sm font-semibold">
                          {t("layout.notifications.label")}
                        </h2>
                        <Button
                          type="button"
                          variant="ghost"
                          onClick={() => setNotificationOpen(false)}
                        >
                          {t("layout.notifications.close")}
                        </Button>
                      </header>
                      {projectId ? (
                        <Link
                          to={projectHistoryPath(projectId)}
                          aria-current={
                            pathname === projectHistoryPath(projectId)
                              ? "page"
                              : undefined
                          }
                          className="ui-link ui-focus ui-hit-target mb-2 flex items-center text-xs"
                          onClick={() => setNotificationOpen(false)}
                        >
                          {t("layout.notifications.projectHistory")}
                        </Link>
                      ) : null}
                      {notificationError ? (
                        <p className="rounded-md bg-red-50 px-2 py-2 text-xs text-red-700">
                          {t("layout.notifications.loadError")}
                        </p>
                      ) : isLoadingNotifications ? (
                        <LoadingSkeleton
                          label={t("layout.notifications.loading")}
                          className="max-h-80 min-h-0 overflow-y-auto"
                        >
                          <SkeletonList />
                        </LoadingSkeleton>
                      ) : notifications.length === 0 ? (
                        <p className="px-1 py-2 text-xs text-[var(--color-muted)]">
                          {t("layout.notifications.empty")}
                        </p>
                      ) : (
                        <ul className="max-h-80 min-h-0 space-y-2 overflow-y-auto pr-1">
                          {notifications.map((notification) => (
                            <li
                              key={notification.id}
                              className="rounded-md border border-[var(--color-border)] px-2 py-2"
                            >
                              <div className="mb-1 flex items-center justify-between gap-2">
                                <span className="text-[10px] font-semibold uppercase tracking-wide text-[var(--color-muted)]">
                                  {notificationKindLabel(notification.kind, t)}
                                </span>
                                <time className="text-[10px] text-[var(--color-muted)]">
                                  {formatDateWithLanguage(
                                    notification.createdAt,
                                    formatter,
                                  )}
                                </time>
                              </div>
                              <p className="text-xs text-[var(--color-text)] wrap-anywhere">
                                <span className="font-medium">
                                  {notification.actorName}
                                </span>
                                <span className="mx-1 text-[var(--color-muted)]">
                                  |
                                </span>
                                {notification.message}
                              </p>
                              {(() => {
                                const to =
                                  resolveNotificationPath(notification);
                                if (!to) {
                                  return null;
                                }
                                return (
                                  <Link
                                    to={to}
                                    className="ui-link ui-focus ui-hit-target mt-1 flex items-center text-xs wrap-anywhere"
                                    onClick={() => setNotificationOpen(false)}
                                  >
                                    {notification.storyTitle ??
                                      t(
                                        "layout.notifications.fallbackInvitationTitle",
                                      )}
                                  </Link>
                                );
                              })()}
                            </li>
                          ))}
                        </ul>
                      )}
                    </PopoverContent>
                  </Popover>
                  <DropdownMenu
                    open={accountOpen}
                    onOpenChange={setAccountOpen}
                  >
                    <DropdownMenuTrigger asChild>
                      <Button
                        type="button"
                        variant="secondary"
                        size="icon"
                        aria-label={t("layout.menu.userMenu")}
                      >
                        <Avatar
                          displayName={user.displayName}
                          avatarUrl={user.avatarUrl}
                          gravatarUrl={user.gravatarUrl}
                          size="sm"
                        />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end">
                      <DropdownMenuLabel>
                        {t("layout.language.label")}
                      </DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        value={i18n.language}
                        onValueChange={(language) => {
                          if (
                            SUPPORTED_LANGUAGES.includes(
                              language as SupportedLanguage,
                            )
                          ) {
                            if (language !== i18n.language) {
                              void i18n.changeLanguage(language);
                            }
                          }
                        }}
                      >
                        <DropdownMenuRadioItem value="ja">
                          {t("layout.language.ja")}
                        </DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="en">
                          {t("layout.language.en")}
                        </DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                      <DropdownMenuSeparator />
                      <DropdownMenuLabel>
                        {t("layout.menu.theme")}
                      </DropdownMenuLabel>
                      <DropdownMenuRadioGroup
                        value={mode}
                        onValueChange={(nextMode) => {
                          setMode(nextMode as "light" | "dark" | "system");
                        }}
                      >
                        <DropdownMenuRadioItem value="light">
                          {t("layout.menu.themeLight")}
                        </DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="dark">
                          {t("layout.menu.themeDark")}
                        </DropdownMenuRadioItem>
                        <DropdownMenuRadioItem value="system">
                          {t("layout.menu.themeSystem")}
                        </DropdownMenuRadioItem>
                      </DropdownMenuRadioGroup>
                      <DropdownMenuSeparator />
                      <DropdownMenuItem className="ui-link" asChild>
                        <Link to="/account">{t("layout.menu.account")}</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem className="ui-link" asChild>
                        <Link to="/install">{t("layout.menu.install")}</Link>
                      </DropdownMenuItem>
                      <DropdownMenuItem className="ui-link" asChild>
                        <a href="/cdn-cgi/access/logout">
                          {t("layout.menu.logout")}
                        </a>
                      </DropdownMenuItem>
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
              ) : null}
            </div>
          </header>
        </div>
        <div className="flex min-h-0 flex-1 flex-col">{children}</div>
      </div>
    </HeaderToolbarContext.Provider>
  );
}

function formatDateWithLanguage(
  isoString: string,
  formatter: Intl.DateTimeFormat,
): string {
  return formatter.format(new Date(isoString));
}
