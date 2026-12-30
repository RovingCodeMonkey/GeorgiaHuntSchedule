import { useQueryClient } from '@tanstack/react-query';
import { useNavigate } from '@tanstack/react-router';
import { useState } from 'react';
import { adminWrites, type DataSourceSummary, type SourceFormInput } from '../../../admin/api';
import { samePageUser } from '../../../api/pageUser';

/** Stages what the form holds and opens the load's preview. */
export function useStage(source: DataSourceSummary): {
  busy: boolean;
  error: unknown;
  stage: (season: number | null, input: SourceFormInput) => Promise<void>;
} {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const stage = async (season: number | null, input: SourceFormInput): Promise<void> => {
    setBusy(true);
    setError(null);
    const stillTheirs = samePageUser();
    try {
      const load = await adminWrites.stageForm(source.key, season, input);
      if (!stillTheirs()) return;
      await queryClient.invalidateQueries({ queryKey: ['admin', 'data'] });
      await navigate({ to: '/admin/data/loads/$loadId', params: { loadId: String(load.id) } });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, stage };
}
