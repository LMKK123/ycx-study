export interface Rect { x: number; y: number; w: number; h: number }
export interface Hotspot { id: string; rect: Rect; audio: string; audioName: string; sourceType: string; order: number; label: string; start?: number; end?: number; text?: string; chinese?: string; chunks?: { english: string; chinese: string }[] }
export interface MediaIssue { type: string; pdfPage: number; assets: string[] }
export interface Page { id: string; pdfPage: number; image: string; width: number; height: number; hotspots: Hotspot[]; unsupportedMedia: MediaIssue[] }
export interface Book { schemaVersion: number; id: string; title: string; level: string; revision: string; cover: string; fullAudio?: string; fullAudioName?: string; pages: Page[] }
export interface BookSummary { id: string; title: string; level: string; revision: string; pageCount: number; hotspotCount: number; hasFullAudio: boolean; cover: string; detail: string }
export interface LibraryIndex { schemaVersion: number; generatedAt: string; totalBooks: number; totalPages: number; books: BookSummary[] }
export interface Progress { lastBook?: string; pages: Record<string, number>; speed: number }
