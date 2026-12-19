import React from 'react';
import { add, reduce, map } from 'lodash';
import { AlertTriangle, Loader2 } from 'lucide-react';

import {
  DownloadingMedia,
  useGetTorrentStatusQuery,
  FileType,
  TorrentStatus,
} from '../../utils/graphql';

import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { formatBytes } from '@/utils/format-bytes';
import { isTorrentStalled } from '@/utils/torrents';

interface DownloadingRow extends DownloadingMedia {
  torrentStatus: TorrentStatus[];
}

export function DownloadingRowsComponent({
  rows,
}: {
  rows: DownloadingMedia[];
}) {
  const { data } = useGetTorrentStatusQuery({
    pollInterval: 2000,
    variables: {
      torrents: rows.map(({ resourceId, resourceType }) => ({
        resourceId,
        resourceType,
      })),
    },
  });

  const displayedRows = rows
    // add torrent status to rows
    .map((row) => {
      const match = data?.torrents.find(
        ({ resourceId }) => row.resourceId === resourceId
      );
      return { ...row, torrentStatus: match ? [match] : [] };
    })
    // regroup episodes of same tv episodes
    // and merge their status in an array
    .reduce((results: DownloadingRow[], curr) => {
      const isStopped =
        typeof curr.torrentStatus[0]?.status === 'number' &&
        curr.torrentStatus[0]?.status === 0;

      if (curr.resourceType === FileType.Episode && !isStopped) {
        const match = results.find((row) =>
          row.title
            .toUpperCase()
            .includes(curr.title.toUpperCase().replace(/ - EPISODE.+/, ''))
        );

        if (match) {
          const [, episode] =
            /EPISODE (\d+)/.exec(curr.title.toUpperCase()) || [];

          return results.map((row) =>
            row.id === match.id
              ? {
                  ...row,
                  torrentStatus: [...row.torrentStatus, ...curr.torrentStatus],
                  title: `${match.title}, ${episode}`,
                }
              : row
          );
        }
      }
      return [...results, curr];
    }, [])
    // compute displayed data on the component
    // from multiple torrent statuses
    .map((row) => {
      const totalPercent =
        reduce(map(row.torrentStatus, 'percentDone'), add, 0) /
        row.torrentStatus.length;

      const percent = Math.round(totalPercent * 10000) / 100;
      const downloadSpeed = reduce(
        map(row.torrentStatus, 'rateDownload'),
        add,
        0
      );

      const firstStatus = row.torrentStatus[0];
      const isStopped =
        typeof firstStatus?.status === 'number' && firstStatus?.status === 0;
      const isStalled = firstStatus ? isTorrentStalled(firstStatus) : false;

      return {
        ...row,
        torrentStatus: { percent, downloadSpeed, isStopped, isStalled },
      };
    });

  return (
    <>
      {displayedRows.map((row) => (
        <div
          key={row.id}
          className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b border-border px-2 py-1.5 text-sm hover:bg-muted/50"
        >
          <div className="shrink-0">
            {row.torrentStatus.isStopped ? (
              <Badge variant="outline" className="text-amber-500">
                Download paused
              </Badge>
            ) : row.torrentStatus.isStalled ? (
              <Badge variant="outline" className="text-amber-500">
                <AlertTriangle className="mr-1 h-3 w-3" />
                Stalled
              </Badge>
            ) : (
              <Badge variant="outline" className="text-blue-500">
                Downloading{' '}
                <Loader2 className="ml-2 h-3.5 w-3.5 animate-spin" />
              </Badge>
            )}
          </div>
          <div className="min-w-0 flex-1 truncate font-semibold uppercase">
            {row.title}
          </div>
          <div className="shrink-0 truncate text-xs uppercase text-muted-foreground">
            ({row.torrent})
          </div>
          <div className="shrink-0 text-xs text-muted-foreground sm:ml-auto">
            ({row.torrentStatus.percent}%
            {row.torrentStatus.downloadSpeed ? (
              <> - {formatBytes(row.torrentStatus.downloadSpeed)}/s</>
            ) : null}
            )
          </div>
          <div className="w-full shrink-0 sm:w-[250px]">
            <Progress value={row.torrentStatus.percent} />
          </div>
        </div>
      ))}
    </>
  );
}
