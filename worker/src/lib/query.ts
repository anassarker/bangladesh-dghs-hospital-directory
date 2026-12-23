// Search/filter SQL builder. Parameterized only — user input never enters
// the SQL string. Pure + unit-tested.

export interface HospitalQuery {
  q?: string; division?: string; district?: string; upazila?: string;
  category?: string; active?: string; // '1' | '0' | undefined(all)
  page?: number; pageSize?: number; sort?: string;
  includeArchived?: boolean;
}

const SORTS: Record<string, string> = {
  name: 'name_en ASC', updated: 'updated_at DESC',
  district: 'district ASC, name_en ASC', beds: 'bed_capacity DESC',
};

export function buildHospitalQuery(params: HospitalQuery): {
  where: string; binds: unknown[]; orderBy: string; limit: number; offset: number; page: number; pageSize: number;
} {
  const clauses: string[] = [];
  const binds: unknown[] = [];
  if (!params.includeArchived) clauses.push('archived_at IS NULL');

  const q = params.q?.trim();
  if (q) {
    const like = `%${q.replace(/[%_\\]/g, '\\$&')}%`;
    const cols = ['name_en', 'name_bn', 'facility_code', 'dghs_facility_id',
      'head_name', 'hospital_phone', 'head_official_phone', 'official_email'];
    clauses.push(`(${cols.map((c) => `${c} LIKE ? ESCAPE '\\'`).join(' OR ')})`);
    binds.push(...cols.map(() => like));
  }
  for (const [key, col] of [['division', 'division'], ['district', 'district'],
    ['upazila', 'upazila'], ['category', 'category']] as const) {
    const v = params[key]?.trim();
    if (v) { clauses.push(`${col} = ?`); binds.push(v); }
  }
  if (params.active === '1' || params.active === '0') {
    clauses.push('is_active = ?'); binds.push(Number(params.active));
  }
  const page = Math.max(1, Math.floor(params.page ?? 1) || 1);
  const pageSize = Math.min(200, Math.max(1, Math.floor(params.pageSize ?? 25) || 25));
  return {
    where: clauses.length ? `WHERE ${clauses.join(' AND ')}` : '',
    binds,
    orderBy: SORTS[params.sort ?? 'name'] ?? SORTS.name,
    limit: pageSize, offset: (page - 1) * pageSize, page, pageSize,
  };
}
