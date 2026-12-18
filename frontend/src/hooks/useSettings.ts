import { useQuery } from '@tanstack/react-query';
import { get } from '@/services/api';
import type { Settings } from '@/types';

export const useSettings = () => useQuery({ queryKey: ['settings'], queryFn: () => get<Settings>('/settings'), staleTime: 60_000 });
