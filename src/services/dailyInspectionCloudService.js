import { supabase } from '../lib/supabaseClient';

export const getDeviceDateKey = (value = new Date()) => {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) throw new Error('올바르지 않은 날짜입니다.');
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
};

export const getDeviceDateYearsAgo = (years, value = new Date()) => {
  const [year, month, day] = getDeviceDateKey(value).split('-').map(Number);
  const targetYear = year - Number(years);
  const lastDay = new Date(Date.UTC(targetYear, month, 0)).getUTCDate();
  return `${targetYear}-${String(month).padStart(2, '0')}-${String(Math.min(day, lastDay)).padStart(2, '0')}`;
};

const mapRecord = (row, signature = null) => ({
  id: row.id,
  date: row.inspection_date,
  inspectionDate: row.inspection_date,
  revision: row.revision,
  answers: row.answers || {},
  actionNotes: row.action_notes || '',
  transportCompanyName: row.transport_company_name || '',
  driverName: row.driver_name || '',
  vehicleNumber: row.vehicle_number || '',
  driverSignature: signature?.signature_data_url || '',
  signatureVersion: signature?.version || null,
  signatureVersionId: row.signature_version_id,
  correctionReason: row.correction_reason || '',
  completedAt: row.completed_at,
  updatedAt: row.updated_at,
  storageMode: 'server'
});

export const readLatestDailyInspectionSignatureFromServer = async () => {
  const { data, error } = await supabase
    .from('daily_inspection_signatures')
    .select('id, version, signature_data_url, created_at')
    .order('version', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) throw error;
  return data || null;
};

export const saveDailyInspectionSignatureToServer = async (signatureDataUrl) => {
  const { data, error } = await supabase.rpc('save_my_daily_inspection_signature', {
    p_signature_data_url: signatureDataUrl
  });
  if (error) throw error;
  return data;
};

export const saveDailyInspectionProfileIdentityToServer = async (identity) => {
  if (
    !identity?.fullName
    || !Object.prototype.hasOwnProperty.call(identity, 'expectedUpdatedAt')
  ) {
    throw new Error('내 정보에 반영할 운전자 정보 또는 서버 기준 버전이 올바르지 않습니다.');
  }

  const expectedUpdatedAt = identity.expectedUpdatedAt == null
    ? null
    : String(identity.expectedUpdatedAt);
  if (expectedUpdatedAt !== null && Number.isNaN(Date.parse(expectedUpdatedAt))) {
    throw new Error('내 정보의 서버 기준 버전이 올바르지 않습니다.');
  }

  const { data, error } = await supabase.rpc('sync_my_daily_inspection_identity', {
    p_full_name: String(identity.fullName).trim(),
    p_transport_company_name: String(identity.transportCompanyName || '').trim(),
    p_vehicle_number: String(identity.vehicleNumber || '').trim(),
    p_expected_identity_updated_at: expectedUpdatedAt
  });
  if (error) throw error;
  if (data !== 'updated' && data !== 'stale') {
    throw new Error('내 정보의 서버 반영 결과를 확인하지 못했습니다.');
  }
  return { updated: data === 'updated', stale: data === 'stale' };
};

const attachSignatures = async (rows) => {
  if (!rows.length) return [];
  const ids = [...new Set(rows.map(row => row.signature_version_id).filter(Boolean))];
  const { data: signatures, error } = await supabase
    .from('daily_inspection_signatures')
    .select('id, version, signature_data_url')
    .in('id', ids);
  if (error) throw error;
  const byId = new Map((signatures || []).map(item => [item.id, item]));
  return rows.map(row => mapRecord(row, byId.get(row.signature_version_id)));
};

export const readDailyInspectionRecordFromServer = async (date) => {
  const { data, error } = await supabase
    .from('daily_inspection_records')
    .select('*')
    .eq('inspection_date', String(date).slice(0, 10))
    .maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return (await attachSignatures([data]))[0];
};

export const listDailyInspectionRecordsFromServer = async (year, month) => {
  const start = `${year}-${String(month).padStart(2, '0')}-01`;
  const endDate = new Date(Number(year), Number(month), 0);
  const end = `${year}-${String(month).padStart(2, '0')}-${String(endDate.getDate()).padStart(2, '0')}`;

  // Daily records and their versioned signatures are related by the existing
  // composite foreign key. Fetch them together to avoid a second network round trip
  // before the monthly preview can be opened.
  const { data, error } = await supabase
    .from('daily_inspection_records')
    .select('*, signature:daily_inspection_signatures!daily_inspection_records_signature_owner_fkey(id, version, signature_data_url)')
    .gte('inspection_date', start)
    .lte('inspection_date', end)
    .order('inspection_date', { ascending: true });
  if (error) throw error;

  return (data || []).map((row) => {
    const embeddedSignature = Array.isArray(row.signature)
      ? row.signature[0]
      : row.signature;
    return mapRecord(row, embeddedSignature || null);
  });
};

export const saveDailyInspectionRecordToServer = async (userId, date, record, signatureVersionId) => {
  if (!userId) throw new Error('서버 저장을 위해 로그인이 필요합니다.');
  if (!signatureVersionId) throw new Error('서명 버전을 확인하지 못했습니다. 서명을 다시 저장해주세요.');
  const payload = {
    user_id: userId,
    inspection_date: String(date).slice(0, 10),
    answers: record.answers,
    action_notes: record.actionNotes || '',
    transport_company_name: record.transportCompanyName,
    driver_name: record.driverName,
    vehicle_number: record.vehicleNumber,
    correction_reason: record.correctionReason || '',
    signature_version_id: signatureVersionId
  };
  const { data, error } = await supabase
    .from('daily_inspection_records')
    .upsert(payload, { onConflict: 'user_id,inspection_date' })
    .select('*')
    .single();
  if (error) throw error;
  return (await attachSignatures([data]))[0];
};

export const listRecentDailyInspectionRecordsFromServer = async (fromDate) => {
  const today = getDeviceDateKey();
  const { data, error } = await supabase
    .from('daily_inspection_records')
    .select('*')
    .gte('inspection_date', fromDate)
    .lte('inspection_date', today)
    .order('inspection_date', { ascending: true });
  if (error) throw error;
  return attachSignatures(data || []);
};

// Legacy migration only needs to know which dates already exist on the server.
// Avoid downloading every record and its signature just to build an existence set.
export const listRecentDailyInspectionDatesFromServer = async (fromDate) => {
  const today = getDeviceDateKey();
  const { data, error } = await supabase
    .from('daily_inspection_records')
    .select('inspection_date')
    .gte('inspection_date', fromDate)
    .lte('inspection_date', today);
  if (error) throw error;
  return (data || []).map((row) => row.inspection_date).filter(Boolean);
};
