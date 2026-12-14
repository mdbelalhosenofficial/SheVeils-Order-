import { useMemo } from 'react';
import { useAuth } from './useAuth';
import { useSettings, useStaffList } from './useAppData';
import { resolveCurrentPermissions } from '@/lib/permissions';

export function usePermissions() {
  const { staff } = useAuth();
  const { data: staffList = [] } = useStaffList();
  const { data: settings } = useSettings();

  return useMemo(
    () => resolveCurrentPermissions(staff, staffList, settings),
    [staff, staffList, settings],
  );
}
