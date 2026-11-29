export type SaveReportRequest = {
  readonly suggestedName: string;
  readonly content: string;
  readonly mimeType?: 'application/json' | 'text/csv' | 'text/plain' | undefined;
};

export type SaveReportResult =
  | { readonly status: 'cancelled' }
  | { readonly status: 'saved'; readonly fileName: string };

export type ShowNotificationRequest = {
  readonly title: string;
  readonly body: string;
};

export type CasahostDesktopApi = {
  readonly app: {
    readonly getVersion: () => Promise<string>;
  };
  readonly auth: {
    readonly saveSecureCredential: (credential: string) => Promise<void>;
    readonly getSecureCredential: () => Promise<string | null>;
    readonly clearSecureCredential: () => Promise<void>;
  };
  readonly files: {
    readonly saveReport: (request: SaveReportRequest) => Promise<SaveReportResult>;
  };
  readonly notifications: {
    readonly show: (request: ShowNotificationRequest) => Promise<void>;
  };
};
