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
