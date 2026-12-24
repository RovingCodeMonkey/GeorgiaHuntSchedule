import { useMutation, type UseMutationResult } from '@tanstack/react-query';
import { downloadExport } from '../../api/queries';
import type { ApiSearchBody } from '../../search/request';
import { countUse } from '../../stats/count';

export interface ExportRequest {
  readonly request: ApiSearchBody;
  readonly format: 'csv' | 'xlsx';
}

/** Downloads every hunt of a search as a file, and counts the download. */
export function useExportDownload(): UseMutationResult<void, Error, ExportRequest> {
  return useMutation({
    mutationFn: ({ request, format }: ExportRequest) => downloadExport(request, format),
    onSuccess: (_file, { format }) => {
      countUse(({ ACTIONS }) => (format === 'csv' ? ACTIONS.exportCsv : ACTIONS.exportXlsx));
    },
  });
}
