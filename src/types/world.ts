export type WorldPackCoverage = "full" | "nt" | "portions";

export interface WorldPackManifest {
  schemaVersion: number;
  id: string;
  abbreviation: string;
  name: string;
  language: string;
  languageName: string;
  countries: string[];
  coverage: WorldPackCoverage;
  licenseName: string;
  licenseUrl?: string;
  licenseText: string;
  creditText: string;
  sourceUrl: string;
  releaseDate: string;
  packVersion: string;
  textDirection?: "ltr" | "rtl";
  cleared: boolean;
  contentChecksum: string;
  sizeBytes: number;
  fileSha256: string;
  bookCount: number;
  verseCount: number;
}

export interface WorldPackInspection {
  manifest: WorldPackManifest;
  sampleBooks: string[];
}

export interface WorldCatalogEntry {
  id: string;
  abbreviation: string;
  name: string;
  language: string;
  languageName: string;
  countries: string[];
  coverage: WorldPackCoverage;
  licenseName: string;
  licenseUrl?: string;
  licenseText: string;
  creditText: string;
  sourceUrl: string;
  releaseDate: string;
  packVersion: string;
  textDirection?: "ltr" | "rtl";
  cleared: boolean;
  downloadUrl: string;
  sha256: string;
  sizeBytes: number;
  bookCount: number;
  verseCount: number;
  contentChecksum: string;
}

export interface WorldCatalog {
  schemaVersion: number;
  updatedAt: string;
  packs: WorldCatalogEntry[];
}

export interface WorldCatalogFetchResult {
  catalog: WorldCatalog;
  fromCache: boolean;
  notModified?: boolean;
  cacheError?: string | null;
}

export interface WorldModeStateDto {
  enabled: boolean;
  language: string | null;
  country: string | null;
  activePackId: string | null;
  activeSyntheticId: number | null;
  installedPacks: WorldPackManifest[];
  catalogUrl: string;
  packsDir: string;
}

export interface WorldDownloadProgressEvent {
  packId: string;
  downloadedBytes: number;
  totalBytes: number;
  status: "downloading" | "verifying" | "completed" | "cancelled" | "failed";
  resumedFromBytes: number;
  error?: string | null;
}

export interface WorldImportPreview {
  stagingToken: string;
  originalFilename: string;
  inspection: WorldPackInspection;
  replacesExistingVersion?: string | null;
}
