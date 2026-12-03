import React, { memo, useMemo, useState } from 'react';
import { View, Text, Pressable, TextInput, FlatList, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { LinearGradient } from 'expo-linear-gradient';
import { useCustomer } from './context';
import { RequestBrandPage } from './request-brand-ui';
import { catalog, hours, supportMenu, type Category, type RequestItem } from './model';
import { photos } from './assets';
import { Badge, Body, Busy, Button, Card, Chips, EmptyState, Heading, Icon, MenuRow, Notice, Page, c, go, s } from './design';

export const RequestCard = memo(function RequestCard({ item }: { item: RequestItem }) {
  const category = catalog.find(category => category.id === item.category);
  return <Pressable accessibilityRole="button" accessibilityLabel={`${item.title}, ${item.label}`} onPress={() => go('request', { id: item.id })} style={local.request}>
    {category ? <Image source={photos[category.photo]} contentFit="cover" cachePolicy="memory-disk" style={local.requestPhoto} accessibilityLabel={category.name} /> : <View style={[local.requestPhoto, local.placeholder]}><Icon name="clipboard" /></View>}
    <View style={{ flex: 1, gap: 5 }}><Text style={local.requestTitle}>{item.title}</Text><Text style={s.caption}>{item.date ?? 'Tarih bilgisi henüz sağlanmadı'}</Text><Text style={s.caption}>{item.location ?? 'Konum bilgisi henüz sağlanmadı'}</Text><Badge state={item.state} label={item.label} /></View><Icon name="arrow" size={18} />
  </Pressable>;
});
function Search({ value, change, filter }: { value: string; change: (text: string) => void; filter?: () => void }) {
  return <View style={local.search}><Icon name="search" color={c.muted} size={21} /><TextInput accessibilityLabel="Hizmet ara" placeholder="Hangi hizmete ihtiyacın var?" placeholderTextColor={c.muted} value={value} onChangeText={change} style={local.searchInput} returnKeyType="search" />{filter && <Pressable accessibilityRole="button" accessibilityLabel="Kategorileri sırala" onPress={filter} style={local.filter}><Icon name="filter" size={21} /></Pressable>}</View>;
}
const CategoryCard = memo(function CategoryCard({ item }: { item: Category }) {
  const visual = catalog.find(category => category.id === item.id)!;
  return <Pressable accessibilityRole="button" accessibilityLabel={`${item.name}${item.available ? '' : ', kullanıma açık değil'}`} onPress={() => go(item.available ? 'service' : 'soon', { category: item.id })} style={local.category}>
    <Image source={photos[visual.photo]} contentFit="cover" cachePolicy="memory-disk" transition={150} style={local.categoryPhoto} accessibilityLabel={`${item.name} hizmet fotoğrafı`} />
    <LinearGradient colors={['transparent', '#031C32E8']} style={local.photoShade} />
    <View style={local.categoryText}><Text style={local.categoryName}>{item.name}</Text><View style={local.categoryArrow}><Icon name="arrow" size={14} color={c.copperText} /></View></View>
    {!item.available && <Text style={local.soon}>Çok yakında</Text>}
  </Pressable>;
});
export { HomeScreen } from './home-screen';
export function CategoriesScreen() {
  const data = useCustomer(), [query, setQuery] = useState(''), [sort, setSort] = useState(false);
  const rows = useMemo(() => { const rows = data.categories.filter(category => category.name.toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr'))); return sort ? [...rows].sort((a, b) => a.name.localeCompare(b.name, 'tr')) : rows; }, [data.categories, query, sort]);
  return <Page title="Hizmet Kategorileri" subtitle="Evin ve yaşam alanların için doğru hizmeti bul." scroll={false}>
    <FlatList data={rows} numColumns={2} keyExtractor={item => item.id} columnWrapperStyle={{ gap: 12 }} initialNumToRender={6} windowSize={5} contentContainerStyle={{ padding: 20, paddingTop: 0, gap: 14 }}
      ListHeaderComponent={<View style={{ gap: 10 }}><Search value={query} change={setQuery} filter={() => setSort(value => !value)} /><Text style={s.caption}>{sort ? 'Ada göre sıralı • A–Z' : 'Hizmet kataloğu'}</Text>{data.error ? <Notice warning>{data.error}</Notice> : null}</View>}
      renderItem={({ item }) => <CategoryCard item={item} />} ListEmptyComponent={data.loading ? <Busy /> : <EmptyState title="Arama sonucu bulunamadı" detail="Başka bir hizmet adıyla tekrar arayabilirsin." icon="search" />} />
  </Page>;
}
export function RequestsScreen() {
  const data = useCustomer(), [filter, setFilter] = useState('Tümü');
  const rows = data.requests.filter(item => filter === 'Tümü' || (filter === 'Tamamlanan' ? item.state === 'completed' : filter === 'İptal' ? item.state === 'cancelled' : !['completed', 'cancelled', 'unknown'].includes(item.state)));
  return <RequestBrandPage title="Taleplerim" subtitle="Hizmetlerinin her adımı burada." scroll={false}>
    <FlatList data={rows} keyExtractor={item => item.id} renderItem={({ item }) => <RequestCard item={item} />} initialNumToRender={8} windowSize={5} contentContainerStyle={{ paddingHorizontal: 20, paddingBottom: 24, gap: 13 }}
      ListHeaderComponent={<View style={{ gap: 16, paddingBottom: 2 }}>{!data.preview?<View style={local.requestActions}><View style={local.requestAction}><Button label="Yeni Talep Oluştur" icon="plus" onPress={() => router.navigate('/kategori')} /></View><View style={local.requestAction}><Button label="Randevularım" tone="outline" onPress={()=>router.push('/appointments/history')}/></View></View>:<Button label="Yeni Talep Oluştur" icon="plus" onPress={() => router.navigate('/kategori')} />}<Chips labels={['Tümü', 'Devam Eden', 'Tamamlanan', 'İptal']} selected={filter} onSelect={setFilter} />{data.error ? <Notice warning>{data.error}</Notice> : null}</View>}
      ListEmptyComponent={data.error ? undefined : data.loading ? <Busy /> : <EmptyState title="Henüz talebiniz yok" detail="İhtiyacın olan hizmeti Kategori sekmesinden seçebilirsin." />} />
  </RequestBrandPage>;
}
export function SupportScreen() {
  const routes = ['profile', 'complaints', 'warranty', 'contact'] as const, icons = ['user', 'info', 'shield', 'mail'];
  return <Page title="Destek Merkezi" subtitle="İhtiyacın olduğunda yanındayız.">
    <LinearGradient colors={[c.navy, '#164C6D']} style={local.supportHero}><View style={local.supportIcon}><Icon name="headphones" color="#EDB391" size={40} /></View><View style={s.flex}><Text style={local.supportTitle}>Sana nasıl{`\n`}yardımcı olabiliriz?</Text><Text style={local.promoBody}>Başvurularını ve hizmet sürecini buradan takip et.</Text></View></LinearGradient>
    {supportMenu.map((label, i) => <MenuRow key={label} label={label} icon={icons[i]} onPress={() => go(routes[i])} />)}
    <View style={{ padding: 12, gap: 7, alignItems: 'center' }}><Icon name="clock" color={c.copperText} /><Text style={s.caption}>{hours}</Text></View>
  </Page>;
}
const local = StyleSheet.create({
  search: { flexDirection: 'row', alignItems: 'center', gap: 9, paddingHorizontal: 14, minHeight: 56, backgroundColor: 'white', borderWidth: 1, borderColor: c.line, borderRadius: 18, boxShadow: '0 5px 15px rgba(8,43,76,.07)' }, searchInput: { flex: 1, minWidth: 0, fontSize: 14, color: c.ink, paddingVertical: 15 }, filter: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  category: { flex: 1, minWidth: 0, height: 155, borderRadius: 20, overflow: 'hidden', backgroundColor: c.navy }, categoryPhoto: { width: '100%', height: '100%' }, photoShade: { position: 'absolute', bottom: 0, top: 30, left: 0, right: 0 }, categoryText: { position: 'absolute', bottom: 14, left: 12, right: 12, flexDirection: 'row', alignItems: 'center', gap: 6 }, categoryName: { flex: 1, color: 'white', fontWeight: '700', fontSize: 16, lineHeight: 21 }, categoryArrow: { width: 24, height: 24, borderRadius: 12, backgroundColor: 'white', alignItems: 'center', justifyContent: 'center' }, soon: { position: 'absolute', top: 10, left: 10, color: c.navy, backgroundColor: 'white', paddingHorizontal: 9, paddingVertical: 5, borderRadius: 8, fontSize: 10, fontWeight: '700' },
  promo: { borderRadius: 22, minHeight: 170, overflow: 'hidden', flexDirection: 'row' }, promoCopy: { flex: 1, padding: 20, zIndex: 1 }, eyebrow: { color: '#F0BB99', fontSize: 9, fontWeight: '700', letterSpacing: 2 }, promoTitle: { color: 'white', fontSize: 25, lineHeight: 30, fontWeight: '800', marginTop: 8, letterSpacing: -.5 }, promoBody: { color: '#DAE5ED', fontSize: 12, lineHeight: 19, marginTop: 9 }, promoImage: { width: '35%', opacity: .75 },
  request: { backgroundColor: 'white', borderRadius: 20, padding: 13, borderWidth: 1, borderColor: '#E8ECF1', flexDirection: 'row', gap: 12, alignItems: 'center' }, requestPhoto: { width: 74, height: 100, borderRadius: 14 }, placeholder: { alignItems: 'center', justifyContent: 'center', backgroundColor: c.pale }, requestTitle: { color: c.ink, fontSize: 15, fontWeight: '700' },
  requestActions: { flexDirection: 'row', gap: 10, alignItems: 'stretch' }, requestAction: { flex: 1, minWidth: 0 },
  supportHero: { padding: 20, borderRadius: 22, flexDirection: 'row', gap: 16, alignItems: 'center', minHeight: 150 }, supportIcon: { width: 65, height: 65, borderRadius: 23, borderColor: '#C86B3270', borderWidth: 1, alignItems: 'center', justifyContent: 'center' }, supportTitle: { color: 'white', fontWeight: '800', fontSize: 22, lineHeight: 27, letterSpacing: -.4 },
});
