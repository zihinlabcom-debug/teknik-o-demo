import React, { memo, useCallback, useMemo, useState } from 'react';
import { FlatList, Keyboard, Modal, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View, useWindowDimensions } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from 'expo-router';
import { useCustomer } from './context';
import { CompactHero } from './compact-hero';
import { CircleButton, EmptyState, Icon, Notice, c, go } from './design';
import { homeBrandSymbol, homeBrandWordmark, homePhotos } from './assets';
import { categoryFilterSupport, categoryRoute, categoryRows, type CategoryRow, type CategorySort } from './category-presentation';

const categoryPhotos = { ...homePhotos, electrical: require('../assets/home-r2/electrical.webp'), plumbing: require('../assets/home-r2/plumbing.webp'), climate: require('../assets/home-r2/climate.webp'), furniture: require('../assets/home-r2/furniture.webp') };
function CategoryHeader({ query, change, filter, preview, error, loading, sorted }: { query: string; change: (value: string) => void; filter: () => void; preview: boolean; error: string; loading: boolean; sorted: CategorySort }) {
  const insets = useSafeAreaInsets(), { width } = useWindowDimensions(), scale = Math.min(width / 390, 1.15);
  return <View>
    <View testID="category-hero"><CompactHero title="Hizmet Kategorileri" subtitle="Eviniz ve işyeriniz için ihtiyaç duyduğunuz tüm hizmetler, tek uygulamada." kind="addresses" onBell={() => go('notifications')} bottomSpace={24 * scale} notice={preview ? <Text accessibilityRole="alert" style={styles.preview}>UI ÖNİZLEME · SENTETİK KATALOG · İŞLEM YOK</Text> : null} /></View>
    <View style={[styles.searchRow, { marginTop: -24 * scale }]}>
      <View style={styles.search}><Icon name="search" color="#4D5C6B" size={21} /><TextInput testID="category-search" accessibilityLabel="Hizmet veya kategori ara" placeholder="Hizmet veya kategori ara..." placeholderTextColor="#66727D" autoCapitalize="none" autoCorrect={false} returnKeyType="search" value={query} onChangeText={change} style={styles.searchInput} />{query !== '' && <Pressable accessibilityRole="button" accessibilityLabel="Aramayı temizle" onPress={() => change('')} style={styles.clear}><Icon name="close" size={16} /></Pressable>}</View>
      <Pressable accessibilityRole="button" accessibilityLabel="Filtrele" onPress={filter} style={styles.filterButton}><Icon name="filter" size={23} color="#293E51" /></Pressable>
    </View>
    {error ? <View style={styles.notice}><Notice warning>{error}</Notice></View> : null}
    {loading && <Text accessibilityRole="status" style={styles.catalogStatus}>Kategori bilgileri yükleniyor…</Text>}
    {sorted !== 'catalog' && <Text style={styles.catalogStatus}>{sorted === 'az' ? 'A’dan Z’ye' : 'Z’den A’ya'} · Kullanılabilir hizmetler önce</Text>}
    <View style={{ height: 16 }} />
  </View>;
}
const CategoryTile = memo(function CategoryTile({ item, width, fontScale }: { item: CategoryRow; width: number; fontScale: number }) {
  const tileWidth = (width - 32 - 16) / 3, compact = width < 360;
  function open() { const route = categoryRoute(item); go(route.screen, route.params); }
  return <Pressable testID={`category-card-${item.key}`} accessibilityRole="button" accessibilityLabel={`${item.name}${item.available ? ', hizmeti incele' : ', çok yakında'}`} onPress={open} style={[styles.card, { width: tileWidth }]}>
    <View style={{ height: tileWidth * .85, overflow: 'hidden', borderTopLeftRadius: 15, borderTopRightRadius: 15 }}>
      {item.photo ? <Image source={categoryPhotos[item.photo]} contentFit="cover" accessibilityLabel={`${item.name} hizmet fotoğrafı`} style={StyleSheet.absoluteFill} /> : <View testID={`category-placeholder-${item.key}`} style={styles.placeholder}><Icon name="tool" color="#BD7746" size={25} /><Text style={styles.placeholderText}>Fotoğraf bekleniyor</Text></View>}
      {!item.available && <View style={styles.soon}><Text style={styles.soonText}>Çok yakında</Text></View>}
    </View>
    <View style={[styles.cardLabel, { minHeight: (compact ? 68 : 60) * Math.max(1, fontScale) }]}><Text testID={`category-name-${item.key}`} style={[styles.cardName, { fontSize: compact ? 12 : 13, lineHeight: compact ? 16 : 17 }]}>{item.name}</Text><Icon name="arrow" color="#C76B2C" size={13} /></View>
  </Pressable>;
});

export function CategoriesScreen() {
  const data = useCustomer(), insets = useSafeAreaInsets(), { width, fontScale } = useWindowDimensions();
  const [query, setQuery] = useState(''), [sort, setSort] = useState<CategorySort>('catalog'), [draftSort, setDraftSort] = useState<CategorySort>('catalog'), [filterOpen, setFilterOpen] = useState(false);
  const rows = useMemo(() => categoryRows(data.categories, query, sort), [data.categories, query, sort]);
  useFocusEffect(useCallback(() => { const entry = Platform.OS === 'ios' ? StatusBar.pushStackEntry({ barStyle: 'light-content' }) : null; return () => { if (entry) StatusBar.popStackEntry(entry); }; }, []));
  function openFilter() { if (Platform.OS !== 'web') Keyboard.dismiss(); setDraftSort(sort); setFilterOpen(true); }
  return <View testID="category-screen" style={styles.screen}>
    <FlatList testID="category-list" data={rows} numColumns={3} keyExtractor={item => item.key} renderItem={({ item }) => <CategoryTile item={item} width={width} fontScale={fontScale} />} columnWrapperStyle={styles.columns} ItemSeparatorComponent={RowGap} initialNumToRender={9} windowSize={5} contentContainerStyle={{ paddingBottom: 20 }} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" showsVerticalScrollIndicator={false}
      ListHeaderComponent={<CategoryHeader query={query} change={setQuery} filter={openFilter} preview={data.preview} error={data.error} loading={data.loading} sorted={sort} />}
      ListEmptyComponent={<EmptyState title="Arama sonucu bulunamadı" detail="Başka bir hizmet veya kategori adıyla tekrar arayın." icon="search" />} />
    <Modal visible={filterOpen} transparent animationType="slide" onRequestClose={() => setFilterOpen(false)}>
      <View style={styles.modalRoot}><Pressable accessibilityRole="button" accessibilityLabel="Filtre panelini kapat" onPress={() => setFilterOpen(false)} style={StyleSheet.absoluteFill} /><View testID="category-filter-panel" accessibilityViewIsModal style={[styles.sheet, { maxHeight: '85%' }]}>
        <ScrollView contentContainerStyle={{ padding: 24, paddingBottom: insets.bottom + 20, gap: 15 }} keyboardShouldPersistTaps="handled">
          <View style={[styles.filterHeading, { justifyContent: 'space-between' }]}><Text accessibilityRole="header" style={styles.sheetTitle}>Filtrele</Text><Pressable accessibilityRole="button" accessibilityLabel="Kapat" onPress={() => setFilterOpen(false)} style={styles.close}><Icon name="close" color="#586878" /></Pressable></View>
          <View style={styles.rule} /><Text accessibilityRole="header" style={styles.sectionTitle}>Hizmet Türü</Text>
          <View style={styles.kindRow}>{['Tümü', 'Ev', 'İşyeri'].map((label, index) => <Pressable key={label} accessibilityRole="radio" aria-checked={index === 0} aria-disabled={index !== 0 && !categoryFilterSupport.homeWorkplace} accessibilityState={{ checked: index === 0, disabled: index !== 0 }} accessibilityLabel={`Hizmet türü: ${label}`} disabled={index !== 0} style={[styles.kind, index === 0 && styles.kindSelected, index !== 0 && { opacity: .5 }]}><Text style={{ color: index === 0 ? 'white' : '#243B50', fontSize: 15 }}>{label}</Text></Pressable>)}</View>
          <Text style={styles.unsupported}>Ev/İşyeri bilgisi katalogda bulunmadığından bu filtre henüz kullanılamıyor.</Text>
          <View style={styles.rule} /><Text accessibilityRole="header" style={styles.sectionTitle}>Sıralama</Text>
          <SortRow label="Popülerliğe Göre" checked={false} disabled={!categoryFilterSupport.popularity} select={() => {}} />
          <Text style={styles.unsupported}>Popülerlik verisi sağlanmadı. Varsayılan sıra mevcut kataloğa dayanır.</Text>
          <SortRow label="A'dan Z'ye" checked={draftSort === 'az'} select={() => setDraftSort('az')} />
          <SortRow label="Z'den A'ya" checked={draftSort === 'za'} select={() => setDraftSort('za')} />
          <Pressable accessibilityRole="button" accessibilityLabel="Varsayılan sıraya dön" onPress={() => setDraftSort('catalog')} style={styles.reset}><Text style={styles.resetText}>Varsayılan sıraya dön</Text></Pressable>
          <Pressable accessibilityRole="button" accessibilityLabel="Uygula" onPress={() => { setSort(draftSort); setFilterOpen(false); }} style={styles.apply}><Text style={styles.applyText}>Uygula</Text></Pressable>
        </ScrollView>
      </View></View>
    </Modal>
  </View>;
}
function RowGap() { return <View style={{ height: 10 }} />; }
function SortRow({ label, checked, select, disabled = false }: { label: string; checked: boolean; select: () => void; disabled?: boolean }) {
  return <Pressable accessibilityRole="radio" accessibilityLabel={label} aria-checked={checked} aria-disabled={disabled} accessibilityState={{ checked, disabled }} disabled={disabled} onPress={select} style={[styles.sortRow, disabled && { opacity: .45 }]}><View style={[styles.radio, checked && { borderColor: '#C86B32' }]}>{checked && <View style={styles.radioDot} />}</View><Text style={styles.sortLabel}>{label}</Text></Pressable>;
}
const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#F6F7FA' }, hero: { overflow: 'hidden', backgroundColor: '#F6F7FA' }, brandRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }, brand: { flexDirection: 'row', alignItems: 'center' }, heroTitle: { color: 'white', fontWeight: '700', letterSpacing: -.5 }, heroBody: { color: 'white', fontWeight: '400' }, preview: { fontSize: 7, lineHeight: 9, color: '#F3D5B4' },
  searchRow: { flexDirection: 'row', gap: 10, paddingHorizontal: 16, alignItems: 'center' }, search: { flex: 1, minWidth: 0, minHeight: 48, paddingHorizontal: 13, gap: 8, flexDirection: 'row', alignItems: 'center', backgroundColor: 'white', borderRadius: 26, boxShadow: '0px 7px 16px rgba(8,35,56,.18)' }, searchInput: { flex: 1, minWidth: 0, paddingVertical: 12, fontSize: 13, color: '#243B50' }, filterButton: { height: 48, width: 48, borderRadius: 24, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center', boxShadow: '0px 6px 16px rgba(8,35,56,.16)' }, clear: { minHeight: 44, width: 25, alignItems: 'center', justifyContent: 'center' }, notice: { paddingHorizontal: 16, paddingTop: 12 }, catalogStatus: { paddingHorizontal: 18, paddingTop: 10, fontSize: 11, lineHeight: 16, color: '#556B7D' },
  columns: { paddingHorizontal: 16, gap: 8 }, card: { borderRadius: 15, backgroundColor: 'white', boxShadow: '0px 4px 9px rgba(12,33,49,.1)' }, cardLabel: { flex: 1, flexDirection: 'row', alignItems: 'center', paddingHorizontal: 7, paddingVertical: 8, gap: 1, borderRadius: 15, backgroundColor: 'white' }, cardName: { flex: 1, flexShrink: 1, color: '#102335', fontWeight: '700', letterSpacing: -.25 }, placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#E9EEF1', gap: 6, padding: 10 }, placeholderText: { color: '#5B6E7D', fontSize: 10, lineHeight: 13, textAlign: 'center' }, soon: { position: 'absolute', top: 6, left: 5, right: 5, alignItems: 'center' }, soonText: { color: '#6C472E', backgroundColor: '#FFF6EAEF', fontSize: 9, lineHeight: 14, paddingHorizontal: 5, borderRadius: 6 },
  modalRoot: { flex: 1, backgroundColor: '#00182C66', justifyContent: 'flex-end' }, sheet: { borderTopLeftRadius: 28, borderTopRightRadius: 28, backgroundColor: 'white', width: '100%', maxWidth: 520, alignSelf: 'center' }, filterHeading: { flexDirection: 'row', alignItems: 'center' }, sheetTitle: { color: '#102638', fontSize: 24, fontWeight: '700' }, close: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' }, rule: { height: 1, backgroundColor: '#E3E7EC' }, sectionTitle: { fontSize: 18, fontWeight: '700', color: '#162D41' }, kindRow: { flexDirection: 'row', gap: 8 }, kind: { flex: 1, minHeight: 44, borderRadius: 14, backgroundColor: '#ECEEF2', alignItems: 'center', justifyContent: 'center' }, kindSelected: { backgroundColor: '#C86B32' }, unsupported: { color: '#697987', fontSize: 12, lineHeight: 17 }, sortRow: { minHeight: 44, flexDirection: 'row', alignItems: 'center', gap: 12 }, radio: { width: 23, height: 23, borderWidth: 1.5, borderRadius: 12, borderColor: '#91A0AB', alignItems: 'center', justifyContent: 'center' }, radioDot: { width: 13, height: 13, borderRadius: 7, backgroundColor: '#C86B32' }, sortLabel: { color: '#1E3448', fontSize: 16 }, reset: { minHeight: 40, justifyContent: 'center' }, resetText: { color: '#A45829', fontSize: 13 }, apply: { minHeight: 52, alignItems: 'center', justifyContent: 'center', borderRadius: 18, backgroundColor: '#C86B32' }, applyText: { color: 'white', fontSize: 18, fontWeight: '700' },
});
