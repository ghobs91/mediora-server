import React, { useState, useEffect, useRef } from 'react';
import { PureQueryOptions } from '@apollo/client';
import { FolderOpen, Loader2, Search } from 'lucide-react';
import { toast } from 'sonner';

import {
  useSearchTorrentLazyQuery,
  useDownloadOwnTorrentMutation,
  useGetQualityQuery,
  FileType,
  Entertainment,
  GetLibraryTvShowsDocument,
  GetDownloadingDocument,
  GetMissingDocument,
} from '../../utils/graphql';

import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { Skeleton } from '@/components/ui/skeleton';
import { Checkbox } from '@/components/ui/checkbox';

import { toBase64 } from '../../utils/to-base64';
import { readClipboardText } from '../../utils/read-clipboard';

import { Media, getDefaultSearchQuery } from './manual-search.helpers';
import { JackettResultsTable } from './jackett-results-table';

function mediaToEntertainment(media: Media): Entertainment {
  return media.__typename === 'EnrichedMovie'
    ? Entertainment.Movie
    : Entertainment.TvShow;
}

interface ManualSearchProps {
  media: Media;
  refetchQueries?: PureQueryOptions[];
  onRequestClose: () => void;
}

export function ManualSearchComponent(props: ManualSearchProps) {
  const [isUploadTorrentLoading, setUploadTorrentLoading] = useState(false);
  const $fileInput = useRef<HTMLInputElement>(null);

  const defaultSearchQuery = getDefaultSearchQuery(props.media);
  const [searchQuery, setSearchQuery] = useState(
    defaultSearchQuery.toLowerCase()
  );

  const handleClose = () => {
    props.onRequestClose();
  };

  const { data: qualityData } = useGetQualityQuery({
    variables: { type: mediaToEntertainment(props.media) },
  });
  const qualities = qualityData?.qualities || [];
  const [quality, setQuality] = useState<string>('');
  const [hideH264, setHideH264] = useState(false);

  const [search, { data, loading, error }] = useSearchTorrentLazyQuery({
    variables: { query: searchQuery },
  });

  const [downloadOwnTorrent] = useDownloadOwnTorrentMutation({
    awaitRefetchQueries: true,
    refetchQueries: [
      { query: GetLibraryTvShowsDocument },
      { query: GetDownloadingDocument },
      { query: GetMissingDocument },
      ...(props.refetchQueries || []),
    ],
    onError: ({ message }) =>
      toast.error(message.replace('GraphQL error: ', '')),
    onCompleted: () => {
      handleClose();
      toast.success('Download episode started');
    },
  });

  const handleUploadTorrent = async (
    event: React.ChangeEvent<HTMLInputElement>
  ) => {
    setUploadTorrentLoading(true);
    const file = event.currentTarget.files?.item(0);

    if (file && props.media.id) {
      const base64 = await toBase64(file);
      await downloadOwnTorrent({
        variables: {
          mediaId: props.media.id,
          mediaType:
            props.media.__typename === 'EnrichedTVEpisode'
              ? FileType.Episode
              : FileType.Movie,
          torrent: base64,
        },
      });
    }

    setUploadTorrentLoading(false);
  };

  const handlePasteMagnetLink = async () => {
    const magnetLink = await readClipboardText();

    if (typeof magnetLink !== 'string' || !magnetLink.startsWith('magnet:')) {
      return toast.error('You dont have a magnet link in your clipboard to paste');
    }

    setUploadTorrentLoading(true);
    try {
      if (props.media.id) {
        await downloadOwnTorrent({
          variables: {
            mediaId: props.media.id,
            mediaType:
              props.media.__typename === 'EnrichedTVEpisode'
                ? FileType.Episode
                : FileType.Movie,
            torrent: magnetLink,
          },
        });
      }
    } finally {
      setUploadTorrentLoading(false);
    }
  };

  const results = data?.results ?? [];
  const visibleResults = hideH264
    ? results.filter((result) => result.codec !== 'x264')
    : results;

  const handleSearch = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    search({
      variables: {
        query: searchQuery,
        quality: quality || undefined,
      },
    });
  };

  useEffect(() => {
    search();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) handleClose();
      }}
    >
      <DialogContent className="max-w-4xl">
        <input
          ref={$fileInput}
          type="file"
          accept=".torrent"
          className="hidden"
          onChange={handleUploadTorrent}
        />
        <DialogHeader>
          <DialogTitle>{defaultSearchQuery}</DialogTitle>
        </DialogHeader>
        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          <form onSubmit={handleSearch} className="flex min-w-[200px] flex-1 gap-2">
            <Input
              value={searchQuery}
              onChange={({ target }) => setSearchQuery(target.value)}
            />
            <Button type="submit" variant="outline" className="shrink-0">
              <Search />
            </Button>
          </form>
          {qualities.length > 0 && (
            <Select value={quality} onValueChange={setQuality}>
              <SelectTrigger className="w-[140px] shrink-0 sm:w-[180px]">
                <SelectValue placeholder="Any quality" />
              </SelectTrigger>
              <SelectContent>
                {qualities.map((q) => (
                  <SelectItem key={q.id} value={q.name}>
                    {q.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          <label className="flex shrink-0 items-center gap-2 text-sm">
            <Checkbox
              checked={hideH264}
              onCheckedChange={(checked) => setHideH264(checked === true)}
            />
            Hide x264/H.264
          </label>
          <Button
            onClick={() => $fileInput.current?.click()}
            disabled={isUploadTorrentLoading}
            className="shrink-0"
          >
            {isUploadTorrentLoading ? (
              <Loader2 className="animate-spin" />
            ) : (
              <FolderOpen />
            )}
            Select own .torrent
          </Button>
          <Button
            onClick={handlePasteMagnetLink}
            disabled={isUploadTorrentLoading}
            className="shrink-0"
          >
            {isUploadTorrentLoading && <Loader2 className="animate-spin" />}
            Paste magnet link
          </Button>
        </div>
        {loading ? (
          <div className="space-y-2">
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        ) : error ? (
          <p
            role="alert"
            className="rounded-md border border-destructive/40 p-4 text-sm text-destructive"
          >
            Search failed: {error.message.replace('GraphQL error: ', '')}
          </p>
        ) : !results.length ? (
          <p className="rounded-md border p-4 text-sm text-muted-foreground">
            No releases found. Try a different query or quality, or check your
            blocked keywords in Settings.
          </p>
        ) : !visibleResults.length ? (
          <p className="rounded-md border p-4 text-sm text-muted-foreground">
            All {results.length} results are x264/H.264. Uncheck “Hide
            x264/H.264” to show them.
          </p>
        ) : (
          <JackettResultsTable
            media={props.media}
            results={visibleResults}
            refetchQueries={props.refetchQueries}
          />
        )}
        <DialogFooter>
          <Button variant="outline" onClick={handleClose}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
