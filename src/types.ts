export interface Hospital {
  id: number;
  dghs_facility_id: string | null;
  facility_code: string | null;
  name_en: string;
  name_bn: string | null;
  head_name: string | null;
  head_designation: string | null;
  head_official_phone: string | null;
  hospital_phone: string | null;
  official_email: string | null;
  division: string | null;
  district: string | null;
  upazila: string | null;
  address: string | null;
  category: string | null;
  bed_capacity: number | null;
  is_active: number;
  source_url: string | null;
  verification_status: string;
  last_verified_at: string | null;
  created_at: string;
  updated_at: string;
  updated_by?: string | null;
  archived_at?: string | null;
}
export interface ListResponse { data: Hospital[]; total: number; page: number; pageSize: number }
export const NA = 'Not Available';
export const show = (v: string | number | null | undefined) =>
  v === null || v === undefined || v === '' ? NA : String(v);
