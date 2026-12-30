import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/hooks/useAuth';
import {
  readLocalJson,
  writeLocalJson,
} from '@/lib/localCache';
import { writeLocalDutySchedule } from '@/lib/duty';
import { resolveCurrentPermissions, writeLocalStaffProfile } from '@/lib/permissions';
import { enqueuePendingAppAction } from '@/lib/offlineQueue';
import { isSupabaseConfigured, supabase } from '@/lib/supabase';
import type {
  AppSettings,
  DutySchedule,
  OwnerActivityLog,
  PositionPresetId,
  StaffMember,
  StaffPermissions,
} from '@/types';
import { refreshPendingQueueStats } from './syncStore';

function isNetworkErr(err: unknown): boolean {
  if (!navigator.onLine) return true;
  if (!err) return false;
  const msg = String((err as { message?: string }).message || err).toLowerCase();
  return (
    msg.includes('failed to fetch') ||
    msg.includes('networkerror') ||
    msg.includes('network request failed') ||
    msg.includes('timeout') ||
    msg.includes('load failed')
  );
}

function getCachedStaffNameMap(): Map<string, string> {
  const map = new Map<string, string>();
  const cached = readLocalJson<StaffMember[]>('staff') || [];
  for (const s of cached) {
    if (s.id && s.name) map.set(s.id, s.name);
  }
  return map;
}

export function useUpdateStaffDutySchedule() {
  const qc = useQueryClient();
  const { user, staff, isOwner: authIsOwner, refreshProfile } = useAuth();
  const cachedStaffList =
    qc.getQueryData<StaffMember[]>(['staff_list']) ||
    readLocalJson<StaffMember[]>('staff') ||
    [];
  const cachedSettings =
    qc.getQueryData<AppSettings>(['settings']) ||
    readLocalJson<AppSettings>('settings') ||
    null;
  const resolved = resolveCurrentPermissions(staff, cachedStaffList, cachedSettings);
  const isOwner = authIsOwner || resolved.isOwner;
  const canManageTeamDuty = isOwner || resolved.perms.manage_team_duty;

  return useMutation({
    onMutate: async (params: { staffId?: string; schedule: DutySchedule }) => {
      const targetId = params.staffId || user?.id || '';
      if (!targetId) return {};
      const stamped: DutySchedule = {
        ...params.schedule,
        updatedAt: new Date().toISOString(),
      };
      writeLocalDutySchedule(targetId, stamped);

      qc.setQueryData<StaffMember[]>(['staff_list'], (old) => {
        if (!old) return old;
        const next = old.map((s) => (s.id === targetId ? { ...s, duty_schedule: stamped } : s));
        writeLocalJson('staff', next);
        return next;
      });

      qc.setQueryData<AppSettings>(['settings'], (old) => {
        if (!old) return old;
        const next: AppSettings = {
          ...old,
          company: {
            ...old.company,
            duty_schedules: {
              ...(old.company?.duty_schedules || {}),
              [targetId]: stamped,
            },
          },
        };
        writeLocalJson('settings', next);
        return next;
      });

      return { targetId, stamped };
    },
    mutationFn: async (params: { staffId?: string; schedule: DutySchedule }) => {
      const targetId = params.staffId || user?.id || '';
      if (!targetId) throw new Error('Staff ID is missing');
      if (targetId !== user?.id && !canManageTeamDuty) {
        throw new Error('আপনার সহকর্মীর ডিউটি শিফট পরিবর্তনের অনুমতি নেই');
      }
      const stamped: DutySchedule = {
        ...params.schedule,
        updatedAt: new Date().toISOString(),
      };
      writeLocalDutySchedule(targetId, stamped);

      const curSettings = qc.getQueryData<AppSettings>(['settings']);
      const baseCompany = curSettings?.company || {
        name: 'SheVeils',
        address: 'Dhaka, Bangladesh',
        phone: '',
      };

      const queueOfflineDuty = async () => {
        await enqueuePendingAppAction({
          id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'update_duty_schedule',
          staffId: targetId,
          schedule: stamped,
          isOwner,
          baseCompany,
          createdAt: new Date().toISOString(),
        });
        await refreshPendingQueueStats();
        return { staffId: targetId, schedule: stamped, syncedToDb: false };
      };

      if (!isSupabaseConfigured || !navigator.onLine) {
        return queueOfflineDuty();
      }

      try {
        const { error: rpcErr } = await supabase.rpc('update_staff_duty_schedule', {
          p_staff_id: targetId,
          p_schedule: stamped,
        });

        let syncedToDb = !rpcErr;

        if (isOwner) {
          const { error: settingsErr } = await supabase
            .from('settings')
            .update({
              company: {
                ...baseCompany,
                duty_schedules: {
                  ...(baseCompany.duty_schedules || {}),
                  [targetId]: stamped,
                },
              },
            })
            .eq('id', 1);
          if (!settingsErr) syncedToDb = true;
        }

        if (rpcErr && !syncedToDb) {
          if (isNetworkErr(rpcErr)) {
            return queueOfflineDuty();
          }
          const msg = String(rpcErr.message || '');
          const isMissingMigration =
            rpcErr.code === '42883' ||
            rpcErr.code === '42703' ||
            /update_staff_duty_schedule|duty_schedule|does not exist|Could not find the function/i.test(
              msg,
            );
          if (!isMissingMigration) {
            throw new Error(msg);
          }
        }

        return { staffId: targetId, schedule: stamped, syncedToDb };
      } catch (err) {
        if (isNetworkErr(err)) {
          return queueOfflineDuty();
        }
        throw err;
      }
    },
    onSuccess: (_res, vars) => {
      if (navigator.onLine) {
        qc.invalidateQueries({ queryKey: ['staff_list'] });
        qc.invalidateQueries({ queryKey: ['owner_activity_logs'] });
        if (isOwner) qc.invalidateQueries({ queryKey: ['settings'] });
        if (!vars.staffId || vars.staffId === user?.id) {
          void refreshProfile();
        }
      }
    },
  });
}

export function useUpdateStaffAccess() {
  const qc = useQueryClient();
  const { user, isOwner, refreshProfile } = useAuth();

  return useMutation({
    onMutate: async (params: {
      staffId: string;
      position: string | null;
      positionPreset: PositionPresetId;
      permissions: Partial<StaffPermissions>;
    }) => {
      const nowIso = new Date().toISOString();
      writeLocalStaffProfile(params.staffId, {
        position: params.position,
        position_preset: params.positionPreset,
        permissions: params.permissions,
        updatedAt: nowIso,
      });

      qc.setQueryData<StaffMember[]>(['staff_list'], (old) => {
        if (!old) return old;
        const next = old.map((s) =>
          s.id === params.staffId
            ? {
                ...s,
                position: params.position,
                position_preset: params.positionPreset,
                permissions: params.permissions,
              }
            : s,
        );
        writeLocalJson('staff', next);
        return next;
      });

      qc.setQueryData<StaffMember[] | null>(['team_admin_list'], (old) => {
        if (!old) return old;
        return old.map((s) =>
          s.id === params.staffId
            ? {
                ...s,
                position: params.position,
                position_preset: params.positionPreset,
                permissions: params.permissions,
              }
            : s,
        );
      });

      qc.setQueryData<AppSettings>(['settings'], (old) => {
        if (!old) return old;
        const next: AppSettings = {
          ...old,
          company: {
            ...old.company,
            staff_profiles: {
              ...(old.company?.staff_profiles || {}),
              [params.staffId]: {
                position: params.position,
                position_preset: params.positionPreset,
                permissions: params.permissions,
                updatedAt: nowIso,
              },
            },
          },
        };
        writeLocalJson('settings', next);
        return next;
      });

      return { nowIso };
    },
    mutationFn: async (params: {
      staffId: string;
      position: string | null;
      positionPreset: PositionPresetId;
      permissions: Partial<StaffPermissions>;
    }) => {
      if (!isOwner) throw new Error('Only owner can manage staff positions and permissions');
      const nowIso = new Date().toISOString();
      const curSettings = qc.getQueryData<AppSettings>(['settings']);
      const baseCompany = curSettings?.company || {
        name: 'SheVeils',
        address: 'Dhaka, Bangladesh',
        phone: '',
      };

      const queueOfflineAccess = async () => {
        await enqueuePendingAppAction({
          id: `app-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          type: 'update_staff_access',
          staffId: params.staffId,
          position: params.position,
          positionPreset: params.positionPreset,
          permissions: params.permissions,
          baseCompany,
          createdAt: nowIso,
        });
        await refreshPendingQueueStats();
        return { ...params, syncedToDb: false };
      };

      if (!isSupabaseConfigured || !navigator.onLine) {
        return queueOfflineAccess();
      }

      try {
        const { error: rpcErr } = await supabase.rpc('update_staff_access', {
          p_staff_id: params.staffId,
          p_position: params.position,
          p_position_preset: params.positionPreset,
          p_permissions: params.permissions,
        });
        let synced = !rpcErr;

        const { error: settingsErr } = await supabase
          .from('settings')
          .update({
            company: {
              ...baseCompany,
              staff_profiles: {
                ...(baseCompany.staff_profiles || {}),
                [params.staffId]: {
                  position: params.position,
                  position_preset: params.positionPreset,
                  permissions: params.permissions,
                  updatedAt: nowIso,
                },
              },
            },
          })
          .eq('id', 1);
        if (!settingsErr) synced = true;

        if (rpcErr && !synced) {
          if (isNetworkErr(rpcErr)) return queueOfflineAccess();
          const msg = String(rpcErr.message || '');
          const isMissingMig =
            rpcErr.code === '42883' ||
            rpcErr.code === '42703' ||
            /update_staff_access|position|permissions|does not exist|Could not find/i.test(msg);
          if (!isMissingMig) throw new Error(msg);
        }

        return { ...params, syncedToDb: synced };
      } catch (err) {
        if (isNetworkErr(err)) return queueOfflineAccess();
        throw err;
      }
    },
    onSuccess: (_res, vars) => {
      if (navigator.onLine) {
        qc.invalidateQueries({ queryKey: ['staff_list'] });
        qc.invalidateQueries({ queryKey: ['team_admin_list'] });
        qc.invalidateQueries({ queryKey: ['settings'] });
        qc.invalidateQueries({ queryKey: ['owner_activity_logs'] });
        if (vars.staffId === user?.id) {
          void refreshProfile();
        }
      }
    },
  });
}

export function useTeamMembersWithEmail(enabled = true) {
  const { user, isOwner } = useAuth();
  return useQuery<StaffMember[] | null>({
    queryKey: ['team_admin_list'],
    enabled: enabled && Boolean(user) && isOwner && isSupabaseConfigured,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc('get_team_members_with_email');
      if (error) {
        const msg = String(error.message || '');
        if (
          error.code === '42883' ||
          /get_team_members_with_email|Could not find the function|does not exist/i.test(msg)
        ) {
          return null;
        }
        throw new Error(msg);
      }
      return Array.isArray(data) ? (data as StaffMember[]) : null;
    },
  });
}

export function useMergeAndRemoveStaff() {
  const { user, isOwner } = useAuth();
  const qc = useQueryClient();

  return useMutation({
    mutationFn: async (params: { removeId: string; keepId?: string | null }) => {
      if (!isOwner) throw new Error('Only owner can manage team members');
      if (params.removeId === user?.id) {
        throw new Error('Cannot remove your own active account');
      }

      const { error: rpcErr } = await supabase.rpc('merge_and_remove_staff', {
        p_remove_id: params.removeId,
        p_keep_id: params.keepId || null,
      });

      if (rpcErr) {
        const msg = String(rpcErr.message || '');
        const missingRpc =
          rpcErr.code === '42883' ||
          /merge_and_remove_staff|Could not find the function|does not exist/i.test(msg);
        if (!missingRpc) {
          throw new Error(msg);
        }

        if (params.keepId && params.keepId !== params.removeId) {
          const { error: createdErr } = await supabase
            .from('orders')
            .update({ created_by: params.keepId })
            .eq('created_by', params.removeId);
          if (createdErr) throw createdErr;

          const { error: updatedErr } = await supabase
            .from('orders')
            .update({ updated_by: params.keepId })
            .eq('updated_by', params.removeId);
          if (updatedErr) throw updatedErr;
        }

        const { error: delErr } = await supabase
          .from('staff')
          .delete()
          .eq('id', params.removeId);
        if (delErr) throw delErr;
      }

      return params;
    },
    onSuccess: (res) => {
      qc.setQueryData<StaffMember[]>(['staff_list'], (old) => {
        if (!old) return old;
        const next = old.filter((s) => s.id !== res.removeId);
        writeLocalJson('staff', next);
        return next;
      });
      qc.setQueryData<StaffMember[] | null>(['team_admin_list'], (old) => {
        if (!old) return old;
        return old.filter((s) => s.id !== res.removeId);
      });
      qc.invalidateQueries({ queryKey: ['staff_list'] });
      qc.invalidateQueries({ queryKey: ['team_admin_list'] });
      qc.invalidateQueries({ queryKey: ['orders'] });
      qc.invalidateQueries({ queryKey: ['orders_range'] });
      qc.invalidateQueries({ queryKey: ['sales_summary'] });
      qc.invalidateQueries({ queryKey: ['owner_activity_logs'] });
    },
  });
}

export function useOwnerActivityLogs(limit = 60, enabled = true) {
  const { user, isOwner } = useAuth();
  return useQuery<OwnerActivityLog[]>({
    queryKey: ['owner_activity_logs', limit],
    enabled: enabled && Boolean(user) && isOwner && isSupabaseConfigured,
    staleTime: 30_000,
    queryFn: async () => {
      if (!navigator.onLine) {
        const cached = readLocalJson<OwnerActivityLog[]>('owner_activity_logs');
        if (cached) return cached;
      }
      try {
        const { data, error } = await supabase.rpc('get_owner_activity_logs', {
          p_limit: limit,
        });
        if (!error && Array.isArray(data)) {
          const rows = data as OwnerActivityLog[];
          writeLocalJson('owner_activity_logs', rows);
          return rows;
        }
        if (error) {
          const msg = String(error.message || '');
          const fallbackNeeded =
            error.code === '42883' ||
            error.code === '42803' ||
            /get_owner_activity_logs|Could not find the function|does not exist|GROUP BY/i.test(
              msg,
            );
          if (!fallbackNeeded) throw new Error(msg);
        }

        const { data: evRows, error: evErr } = await supabase
          .from('order_events')
          .select('id, order_id, staff_id, action, detail, created_at, orders(order_no, name)')
          .order('created_at', { ascending: false })
          .limit(limit);
        if (evErr) throw evErr;

        const staffMap = getCachedStaffNameMap();
        const mapped: OwnerActivityLog[] = (evRows || []).map((row) => {
          const r = row as Record<string, unknown>;
          const ord = (r.orders as { order_no?: number; name?: string } | null) || null;
          const sid = typeof r.staff_id === 'string' ? r.staff_id : null;
          return {
            id: `order-${String(r.id)}`,
            category: 'order',
            action: String(r.action || 'updated'),
            actor_name: (sid && staffMap.get(sid)) || 'System',
            target_name: ord?.name || null,
            order_no: ord?.order_no ?? null,
            detail: (r.detail as Record<string, unknown> | null) || {},
            created_at: String(r.created_at || ''),
          };
        });
        writeLocalJson('owner_activity_logs', mapped);
        return mapped;
      } catch (err) {
        const cached = readLocalJson<OwnerActivityLog[]>('owner_activity_logs');
        if (cached && isNetworkErr(err)) return cached;
        throw err;
      }
    },
  });
}
