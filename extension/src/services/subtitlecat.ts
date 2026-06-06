// extension/src/services/subtitlecat.ts
//
// SubtitleCat search + download helper for the asbplayer fork.
//
// Design: this mirrors the existing online-subtitle-source pattern used by Jimaku
// (see extension/src/services/subtitle-sources.ts). The dialog/import flow in
// asbplayer expects "candidates" shaped as { name, url } where `url` is a DIRECT
// link to a subtitle file. The existing controller (video-data-sync-controller.ts,
// _subtitlesForUrl) fetches that url and loads it onto the page <video>. So all we
// have to provide is: search -> list of { name, url } candidates pointing at .srt
// files. Loading + dual-subtitle display is handled by code that already exists.
//
// NOTE: SubtitleCat has no public API. This scrapes HTML, so the selectors below are
// the fragile part — if SubtitleCat changes their markup, fix it HERE only.
//
// Requires host permission for https://subtitlecat.com/* (added to the chrome branch
// of extension/wxt.config.ts in this fork).

const BASE = 'https://subtitlecat.com';

/** Matches the { name, url } shape the asbplayer import flow already consumes. */
export interface SubtitleCatCandidate {
    name: string; // shown in the list, also becomes the loaded subtitle's filename
    url: string; // direct .srt URL
    language?: string; // best-effort language label
}

export interface SubtitleCatResult {
    title: string;
    detailUrl: string; // absolute URL to the detail page
}

function absolute(href: string): string {
    if (href.startsWith('http')) return href;
    return `${BASE}/${href.replace(/^\//, '')}`;
}

async function getDocument(url: string): Promise<Document> {
    const res = await fetch(url, {
        credentials: 'omit',
        headers: { Accept: 'text/html' },
    });
    if (!res.ok) {
        throw new Error(`SubtitleCat request failed: ${res.status} ${url}`);
    }
    const html = await res.text();
    return new DOMParser().parseFromString(html, 'text/html');
}

// Friendly names for the language codes SubtitleCat puts in .srt filenames
// (e.g. ...-zh-CN.srt, ...-fr.srt). Falls back to the raw code when unknown.
const LANG_NAMES: Record<string, string> = {
    en: 'English',
    fr: 'French',
    es: 'Spanish',
    de: 'German',
    it: 'Italian',
    pt: 'Portuguese',
    'pt-BR': 'Portuguese (Brazil)',
    nl: 'Dutch',
    da: 'Danish',
    sv: 'Swedish',
    no: 'Norwegian',
    fi: 'Finnish',
    pl: 'Polish',
    ru: 'Russian',
    tr: 'Turkish',
    ar: 'Arabic',
    fa: 'Persian',
    he: 'Hebrew',
    hi: 'Hindi',
    id: 'Indonesian',
    ja: 'Japanese',
    ko: 'Korean',
    'zh-CN': 'Chinese (Simplified)',
    'zh-TW': 'Chinese (Traditional)',
    cs: 'Czech',
    el: 'Greek',
    hu: 'Hungarian',
    ro: 'Romanian',
    th: 'Thai',
    vi: 'Vietnamese',
    uk: 'Ukrainian',
};

function languageFromSrtUrl(url: string): { code?: string; name?: string } {
    const m = url.match(/-([A-Za-z]{2}(?:-[A-Za-z]{2})?)\.srt(?:\?|$)/);
    if (!m) return {};
    const code = m[1];
    return { code, name: LANG_NAMES[code] ?? code };
}

/**
 * Search SubtitleCat. Returns result rows (title + detail page URL).
 * Detail URLs look like /subs/<id>/<slug>.html .
 */
export async function searchSubtitleCat(query: string): Promise<SubtitleCatResult[]> {
    const url = `${BASE}/index.php?search=${encodeURIComponent(query)}`;
    const doc = await getDocument(url);

    const anchors = Array.from(doc.querySelectorAll('a[href]')) as HTMLAnchorElement[];
    const seen = new Set<string>();
    const results: SubtitleCatResult[] = [];

    for (const a of anchors) {
        const href = a.getAttribute('href') ?? '';
        // Detail pages look like subs/158/Some.Title.html (href is usually relative).
        if (!/(^|\/)subs\/\d+\/[^"'<>]*\.html/i.test(href)) continue;
        const detailUrl = absolute(href);
        if (seen.has(detailUrl)) continue;
        seen.add(detailUrl);
        const title = (a.textContent ?? '').trim();
        if (!title) continue;
        results.push({ title, detailUrl });
    }

    return results;
}

/**
 * Open a detail page and list the per-language .srt download candidates.
 * SubtitleCat auto-translates, so many languages are machine-generated.
 */
export async function getSubtitleCandidates(detailUrl: string): Promise<SubtitleCatCandidate[]> {
    const doc = await getDocument(detailUrl);
    const candidates: SubtitleCatCandidate[] = [];
    const seen = new Set<string>();

    const anchors = Array.from(doc.querySelectorAll('a[href]')) as HTMLAnchorElement[];
    for (const a of anchors) {
        const href = a.getAttribute('href') ?? '';
        // Download links are direct .srt URLs (the anchor text is just "Download").
        if (!/\.srt(\?|$)/i.test(href)) continue;

        const url = absolute(href);
        if (seen.has(url)) continue;
        seen.add(url);

        // Language: prefer the code embedded in the .srt filename (reliable),
        // fall back to the row's visible text with "Download"/votes stripped.
        const fromUrl = languageFromSrtUrl(url);
        const row = a.closest('tr, li, div, p');
        const rowText = (row?.textContent ?? '')
            .replace(/download/gi, '')
            .replace(/[👍👎]/g, '')
            .replace(/\s+/g, ' ')
            .trim();
        const language = fromUrl.name ?? (rowText.length > 0 && rowText.length < 40 ? rowText : undefined);

        const baseName = (fromUrl.code ?? language ?? 'subtitle').replace(/\s+/g, '_');
        candidates.push({ name: `${baseName}.srt`, url, language });
    }

    return candidates;
}

/**
 * Convenience client mirroring JimakuClient's role, but requires no API key.
 * Use from the dialog: search -> pick a result -> getSubtitleCandidates -> import.
 */
export class SubtitleCatClient {
    private readonly _minRequestIntervalMs: number;
    private _lastRequestMs?: number;

    constructor({ minRequestIntervalMs = 800 }: { minRequestIntervalMs?: number } = {}) {
        this._minRequestIntervalMs = minRequestIntervalMs;
    }

    private async _throttle() {
        if (this._lastRequestMs === undefined) return;
        const wait = this._minRequestIntervalMs - (Date.now() - this._lastRequestMs);
        if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    }

    async search(query: string): Promise<SubtitleCatResult[]> {
        await this._throttle();
        const r = await searchSubtitleCat(query);
        this._lastRequestMs = Date.now();
        return r;
    }

    async candidates(detailUrl: string): Promise<SubtitleCatCandidate[]> {
        await this._throttle();
        const r = await getSubtitleCandidates(detailUrl);
        this._lastRequestMs = Date.now();
        return r;
    }
}

/**
 * Optional: download a candidate as a File (only needed if you bypass the existing
 * url-based import flow and want to hand File objects to handleFiles() directly).
 */
export async function downloadCandidateAsFile(candidate: SubtitleCatCandidate): Promise<File> {
    const res = await fetch(candidate.url, { credentials: 'omit' });
    if (!res.ok) throw new Error(`Subtitle download failed: ${res.status} ${candidate.url}`);
    const blob = await res.blob();
    return new File([blob], candidate.name, { type: 'text/plain' });
}
