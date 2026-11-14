import 'server-only';
import { MobileError } from './mobile-principal';

// Keep SDK query generics outside this boundary; validate the selected query
// and its result before using them.
type MobileCatalogReader = {
    from(table: 'service_categories'): {
        select(columns: 'code'): unknown;
    };
};

type ActiveCategoryQuery = {
    eq(column: 'is_active', value: true): unknown;
};

function isActiveCategoryQuery(query: unknown): query is ActiveCategoryQuery {
    return typeof query === 'object' && query !== null &&
        'eq' in query && typeof query.eq === 'function';
}

function isCategoryRows(data: unknown): data is readonly { code: string | null }[] {
    return Array.isArray(data) && data.every((row: unknown) =>
        typeof row === 'object' && row !== null && 'code' in row &&
        (typeof row.code === 'string' || row.code === null));
}

export async function mobileCategories(db: MobileCatalogReader, categories: readonly {
    id: string;
    label: string;
}[]) {
    const query = db.from('service_categories').select('code');
    if (!isActiveCategoryQuery(query))
        throw new MobileError(503, 'catalog_unavailable');
    const result: unknown = await query.eq('is_active', true);
    if (typeof result !== 'object' || result === null || ('error' in result && result.error))
        throw new MobileError(503, 'catalog_unavailable');
    const data = 'data' in result ? result.data : null;
    if (data != null && !isCategoryRows(data))
        throw new MobileError(503, 'catalog_unavailable');
    const active = new Set((data ?? []).map(c => c.code));
    return categories.filter(c => c.id !== 'moving' && active.has(c.id === 'sofa_cleaning' || c.id === 'carpet_cleaning' ? 'upholstery_carpet' : c.id)).map(c => ({ id: c.id, name: c.label }));
}
