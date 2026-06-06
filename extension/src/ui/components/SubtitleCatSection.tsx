// extension/src/ui/components/SubtitleCatSection.tsx
//
// Self-contained SubtitleCat search UI, rendered inside OnlineSubtitleSourceDialog.
// Requires no API key. Reuses the dialog's existing onImport({name,url}) callback,
// which fetches the .srt and adds it as a subtitle track on the page <video>.
// Import two different languages to get dual subtitles.

import React, { useCallback, useState } from 'react';
import Box from '@mui/material/Box';
import Stack from '@mui/material/Stack';
import TextField from '@mui/material/TextField';
import Button from '@mui/material/Button';
import Typography from '@mui/material/Typography';
import List from '@mui/material/List';
import ListItemButton from '@mui/material/ListItemButton';
import ListItemText from '@mui/material/ListItemText';
import CircularProgress from '@mui/material/CircularProgress';
import Alert from '@mui/material/Alert';
import Divider from '@mui/material/Divider';
import Chip from '@mui/material/Chip';
import Accordion from '@mui/material/Accordion';
import AccordionSummary from '@mui/material/AccordionSummary';
import AccordionDetails from '@mui/material/AccordionDetails';
import ExpandMoreIcon from '@mui/icons-material/ExpandMore';
import { SubtitleCatClient, SubtitleCatResult, SubtitleCatCandidate } from '@/services/subtitlecat';

interface Props {
    onImport: (file: { name: string; url: string }) => Promise<void>;
    detectedTitleHint?: string;
}

const client = new SubtitleCatClient();

export default function SubtitleCatSection({ onImport, detectedTitleHint }: Props) {
    const [query, setQuery] = useState<string>(detectedTitleHint ?? '');
    const [searching, setSearching] = useState(false);
    const [results, setResults] = useState<SubtitleCatResult[]>([]);
    const [error, setError] = useState<string>();

    // candidates per detail URL, loaded lazily when a result is expanded
    const [candidates, setCandidates] = useState<Record<string, SubtitleCatCandidate[]>>({});
    const [loadingDetail, setLoadingDetail] = useState<string>();
    const [importing, setImporting] = useState<string>();

    const handleSearch = useCallback(async () => {
        if (query.trim().length === 0) return;
        setError(undefined);
        setSearching(true);
        try {
            setResults(await client.search(query.trim()));
        } catch (e) {
            setError(e instanceof Error ? e.message : String(e));
        } finally {
            setSearching(false);
        }
    }, [query]);

    const handleExpand = useCallback(
        async (detailUrl: string, isExpanded: boolean) => {
            if (!isExpanded || candidates[detailUrl] !== undefined) return;
            setLoadingDetail(detailUrl);
            try {
                const list = await client.candidates(detailUrl);
                setCandidates((c) => ({ ...c, [detailUrl]: list }));
            } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
            } finally {
                setLoadingDetail(undefined);
            }
        },
        [candidates]
    );

    const handleImport = useCallback(
        async (candidate: SubtitleCatCandidate) => {
            setError(undefined);
            setImporting(candidate.url);
            try {
                await onImport({ name: candidate.name, url: candidate.url });
            } catch (e) {
                setError(e instanceof Error ? e.message : String(e));
            } finally {
                setImporting(undefined);
            }
        },
        [onImport]
    );

    return (
        <Box>
            <Stack spacing={1.5}>
                <Typography variant="subtitle2" color="text.secondary">
                    SubtitleCat (no API key) — import two languages for dual subtitles
                </Typography>

                {error && <Alert severity="error">{error}</Alert>}

                <Box sx={{ display: 'flex', gap: 1 }}>
                    <TextField
                        size="small"
                        fullWidth
                        label="Search SubtitleCat"
                        value={query}
                        onChange={(e) => setQuery(e.target.value)}
                        onKeyDown={(e) => {
                            if (e.key === 'Enter') handleSearch();
                        }}
                    />
                    <Button variant="contained" onClick={handleSearch} disabled={searching}>
                        {searching ? <CircularProgress size={20} /> : 'Search'}
                    </Button>
                </Box>

                {results.map((r) => (
                    <Accordion
                        key={r.detailUrl}
                        disableGutters
                        onChange={(_, expanded) => handleExpand(r.detailUrl, expanded)}
                    >
                        <AccordionSummary expandIcon={<ExpandMoreIcon />}>
                            <Typography variant="body2" noWrap>
                                {r.title}
                            </Typography>
                        </AccordionSummary>
                        <AccordionDetails>
                            {loadingDetail === r.detailUrl && <CircularProgress size={20} />}
                            {candidates[r.detailUrl] && candidates[r.detailUrl].length === 0 && (
                                <Typography variant="caption" color="text.secondary">
                                    No downloadable subtitles found on this page.
                                </Typography>
                            )}
                            <List dense disablePadding>
                                {candidates[r.detailUrl]?.map((c) => (
                                    <ListItemButton
                                        key={c.url}
                                        disabled={importing !== undefined}
                                        onClick={() => handleImport(c)}
                                    >
                                        <ListItemText
                                            primary={c.language ?? c.name}
                                            secondary={importing === c.url ? 'Importing…' : 'Click to add as a track'}
                                        />
                                        {importing === c.url ? (
                                            <CircularProgress size={16} />
                                        ) : (
                                            <Chip size="small" label="Import" />
                                        )}
                                    </ListItemButton>
                                ))}
                            </List>
                        </AccordionDetails>
                    </Accordion>
                ))}
            </Stack>
            <Divider sx={{ my: 2 }} />
        </Box>
    );
}
