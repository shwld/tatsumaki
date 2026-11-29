import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "./ui/button";

type ErrorRetryProps = {
  message: string;
  onRetry: () => Promise<void>;
};

export function ErrorRetry({ message, onRetry }: ErrorRetryProps) {
  const [isRetrying, setIsRetrying] = useState(false);
  const { t } = useTranslation();

  const handleRetry = async () => {
    setIsRetrying(true);
    try {
      await onRetry();
    } finally {
      setIsRetrying(false);
    }
  };

  return (
    <div
      className="mt-4 rounded-md border border-red-200 bg-red-50 px-4 py-3 dark:border-red-900 dark:bg-red-950"
      role="alert"
    >
      <p className="text-sm text-red-700 dark:text-red-300">{message}</p>
      <Button
        variant="secondary"
        className="mt-2"
        onClick={() => {
          void handleRetry();
        }}
        disabled={isRetrying}
      >
        {isRetrying ? t("errorRetry.retrying") : t("errorRetry.retry")}
      </Button>
    </div>
  );
}
