export interface MessagePage {
  slug: string;
  url: string;
  h1: string;
  heading: string | null;
  number: number | null;
  title: string;
  date: string | null;
  bodyHtml: string;
  bodyMarkdown: string;
  bodyText: string;
  kind?: 'intro';
  order: number;
  indexInGroup?: number;
  sectionSlug?: string;
  sectionTitle?: string;
  groupSlug?: string;
  groupTitle?: string;
  groupDirect?: boolean;
}

export interface MessageGroup {
  id: string;
  title: string;
  order: number;
  slug: string;
  direct?: boolean;
  pages: MessagePage[];
}

export interface Section {
  id: string;
  slug: string;
  title: string;
  description?: string;
  groups: MessageGroup[];
}

export interface MessagesArchive {
  source: string;
  fetchedAt: string;
  builtAt: string;
  counts: {
    pages: number;
    sections: number;
  };
  intro: MessagePage;
  sections: Section[];
}

export interface ResourceItem {
  id: number;
  slug: string;
  title: string;
  version?: string;
  author?: string;
  category?: string;
  date?: string;
  description?: string;
  url: string;
  fileInfo?: string;
  downloadUrl?: string;
  file?: {
    name: string;
    path: string;
    bytes: number;
    contentType: string;
  };
}

export interface ResourcesArchive {
  source: string;
  fetchedAt: string;
  count: number;
  resources: ResourceItem[];
}

export interface EnrichedResource extends ResourceItem {
  hasMarkdown: boolean;
  bodyMarkdown: string;
  bodyHtml: string;
  bodyText: string;
  pdfHref: string | null;
  directDownload: boolean;
}

export interface PageNeighbour {
  slug: string;
  title: string;
}

export interface SearchEntry {
  kind: 'page' | 'resource';
  slug: string;
  href: string;
  title: string;
  date: string;
  dateIso?: string;
  section: string;
  text: string;
  download?: string;
}

export interface ManifestPage {
  slug: string;
  number: number | null;
  title: string;
  date: string | null;
  kind?: 'intro';
  sectionSlug?: string;
  sectionTitle?: string;
  groupSlug?: string;
  groupTitle?: string;
  groupDirect?: boolean;
}

export interface ManifestGroup {
  id: string;
  slug: string;
  title: string;
  order: number;
  direct?: boolean;
  pages: string[];
}

export interface ManifestSection {
  id: string;
  slug: string;
  title: string;
  description?: string;
  groups: ManifestGroup[];
}

export interface ArchiveManifest {
  source: string;
  fetchedAt: string;
  builtAt: string;
  counts: {
    pages: number;
    sections: number;
  };
  introSlug: string;
  resourceCount: number;
  pages: ManifestPage[];
  sections: ManifestSection[];
}

export interface PageData extends ManifestPage {
  url: string;
  bodyHtml: string;
  prev: PageNeighbour | null;
  next: PageNeighbour | null;
}

export interface ResourceIndexItem {
  id: number;
  slug: string;
  title: string;
  category?: string;
  date?: string;
  fileInfo?: string;
  pdfHref: string | null;
  directDownload: boolean;
  hasMarkdown: boolean;
  fileName?: string;
  children?: PageNeighbour[];
}

export interface ResourcesIndex {
  count: number;
  categories: Array<{
    name: string;
    items: ResourceIndexItem[];
  }>;
}

export interface ResourcePageData extends ResourceItem {
  hasMarkdown: boolean;
  bodyHtml: string;
  pdfHref: string | null;
  directDownload: boolean;
  /** Sub-pages for split resources (links shown on the overview page). */
  children?: PageNeighbour[];
  /** Full weekday switcher links on each split sub-page (labels are short, for buttons). */
  siblings?: PageNeighbour[];
  /** Parent overview page on each split sub-page. */
  parent?: PageNeighbour;
  prev?: PageNeighbour | null;
  next?: PageNeighbour | null;
}
