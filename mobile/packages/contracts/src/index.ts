export type Role = 'customer' | 'technician';
export type Account = {
    id: string;
    role: Role;
    active: true;
};
export function parseAccount(value: unknown, role: Role): Account { const a = value as Account; if (!a || typeof a.id !== 'string' || a.role !== role || a.active !== true)
    throw Error('account_unavailable'); return { id: a.id, role: a.role, active: true }; }
export type Summary = {
    id: string;
    status?: string; label?: string;
};
export const capabilities = Object.freeze({ readOnly: true, serviceMutations: false, finance: false, push: false });

export function parseSummaries(value:unknown):Summary[]{if(!Array.isArray(value)||value.length>50)throw Error('invalid_summaries');return value.map(row=>{if(!row||typeof row.id!=='string'||!/^[a-f0-9-]{36}$/i.test(row.id)||row.status!==undefined&&typeof row.status!=='string'||row.label!==undefined&&typeof row.label!=='string')throw Error('invalid_summary');return {id:row.id,status:row.status,label:row.label}})}
