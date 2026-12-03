import React, { createContext, useContext, useState } from 'react';
import { View, Text, ScrollView, Pressable, TextInput, Image, Modal, ActivityIndicator, StyleSheet, useWindowDimensions } from 'react-native';
import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { Stack } from 'expo-router';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { Brand, Card, Action, Icon, SectionTitle, TabBar, HeroBackdrop, colors as c, s, type IconName } from './design';
import { studioScreens, studioGroups, studioByKey, visualStates, servicePreviewChain, type StudioScreen } from './studio-catalog';

// Deliberately separate from account/session/API state. Everything here is
// in-memory presentation state; there is no transport or persistence adapter.
type Draft = { values: Record<string, string>; put: (key: string, value: string) => void };
const StudioDraft = createContext<Draft>({ values: {}, put: () => {} });
export function StudioLayout() {
  const [values, setValues] = useState<Record<string, string>>({});
  if (!__DEV__) return <Redirect href="/login" />;
  return <StudioDraft.Provider value={{ values, put: (key, value) => setValues(old => ({ ...old, [key]: value })) }}><Stack screenOptions={{ headerShown: false }} /></StudioDraft.Provider>;
}
const statusArt = {
  empty: require('../assets/studio/empty.png'),
  offline: require('../assets/studio/offline.png'),
  failed: require('../assets/studio/failed.png'),
  expired: require('../assets/studio/expired.png'),
  review: require('../assets/studio/review.png'),
  success: require('../assets/studio/success.png'),
};
const domainArt: Record<string, number> = {
  account: require('../assets/profile.png'), jobs: require('../assets/profile.png'),
  appointments: require('../assets/calendar.png'), service: require('../assets/studio/success.png'),
  extra: require('../assets/studio/extra.png'),
  cancellation: require('../assets/studio/cancel.png'),
  refund: require('../assets/earnings.png'), earnings: require('../assets/earnings.png'),
  profile: require('../assets/security.png'), notifications: require('../assets/notifications.png'),
  support: require('../assets/support.png'), contact: require('../assets/support.png'), state: statusArt.review,
};
export function studioGo(key: string, domain?: string) {
  router.push({ pathname: '/studio/[screen]', params: { screen: key, ...(domain ? { domain } : {}) } });
}
function groupHome(group: string) { router.push({ pathname: '/studio', params: { group } }); }
function back() { if (router.canGoBack()) router.back(); else router.replace('/studio'); }
const tabFor = (group: string) => group === 'jobs' || group === 'service' || group === 'extra' || group === 'cancellation' || group === 'contact' ? 'islerim' : group === 'appointments' ? 'randevularim' : group === 'earnings' || group === 'refund' ? 'kazanc' : 'ayarlar';
function Ribbon() {
  const {screen,domain} = useLocalSearchParams<{screen?:string;domain?:string}>();
  function inspect(offset:number) {
    if(domain && screen?.startsWith('state--')) {
      const domains=studioGroups.filter(group=>group.key!=='state');
      const position=Math.max(0,domains.findIndex(group=>group.key===domain))*visualStates.length+Math.max(0,visualStates.findIndex(item=>item.key===screen));
      const target=(position+offset+domains.length*visualStates.length)%(domains.length*visualStates.length);
      router.replace({pathname:'/studio/[screen]',params:{screen:visualStates[target%visualStates.length].key,domain:domains[Math.floor(target/visualStates.length)].key}});
    } else {
      const index=studioScreens.findIndex(item=>item.key===screen);
      router.replace({pathname:'/studio/[screen]',params:{screen:studioScreens[(index+offset+studioScreens.length)%studioScreens.length].key}});
    }
  }
  return <View style={u.ribbon}><Text numberOfLines={1} style={[u.ribbonText,{flex:1}]}>TASARIM SENARYOSU · Gerçek işlem yok</Text><Pressable accessibilityRole="button" accessibilityLabel="Önceki tasarım senaryosu" onPress={()=>inspect(-1)} style={u.inspectorButton}><Icon name="back" size={17} color={c.copperText} /></Pressable><Pressable accessibilityRole="button" accessibilityLabel="Sonraki tasarım senaryosu" onPress={()=>inspect(1)} style={u.inspectorButton}><Icon name="arrow" size={17} color={c.copperText} /></Pressable></View>;
}
function Notice({ children, danger = false }: { children: React.ReactNode; danger?: boolean }) { return <View style={[u.notice, danger && { backgroundColor: '#FBEFF0' }]}><Icon name={danger ? 'shield' : 'info'} size={18} color={danger ? c.red : c.mid} /><Text style={u.noticeText}>{children}</Text></View>; }
function LinkRow({ title, subtitle, icon = 'arrow', onPress }: { title: string; subtitle?: string; icon?: IconName; onPress: () => void }) { return <Pressable accessibilityRole="button" accessibilityLabel={title} onPress={onPress} style={u.link}><View style={u.tile}><Icon name={icon} size={21} /></View><View style={{ flex: 1, gap: 4 }}><Text style={u.linkTitle}>{title}</Text>{subtitle ? <Text style={u.meta}>{subtitle}</Text> : null}</View><Icon name="arrow" size={17} /></Pressable>; }
function Hero({ title, group, icon = 'work' }: { title: string; group: string; icon?: IconName }) {
  const insets = useSafeAreaInsets();
  return <View style={[u.hero, { paddingTop: Math.max(10, insets.top + 8) }]}><HeroBackdrop /><View style={u.heroTop}><Pressable accessibilityRole="button" accessibilityLabel="Geri" onPress={back} style={u.back}><Icon name="back" color="white" /></Pressable><Brand /><Pressable accessibilityRole="button" accessibilityLabel="Tüm tasarım akışları" onPress={() => router.push('/studio')} style={u.catalogButton}><Icon name="document" size={21} color="white" /></Pressable></View><View style={u.heroCopy}><View style={{ flex: 1, gap: 6 }}><Text style={u.eyebrow}>{group}</Text><Text accessibilityRole="header" style={u.heroTitle}>{title}</Text></View><View style={u.heroIcon}><Icon name={icon} size={27} color={c.lightCopper} /></View></View></View>;
}
function Frame({ title, group, icon, active, children }: { title: string; group: string; icon: IconName; active: string; children: React.ReactNode }) {
  return <View style={s.screen}><Ribbon /><Hero title={title} group={group} icon={icon} /><ScrollView testID="studio-scroll" contentContainerStyle={u.body} keyboardShouldPersistTaps="handled">{children}</ScrollView><TabBar active={active} onSelect={key => router.push(`/preview/${key}` as '/preview/home')} /></View>;
}
function Badge({ label, tone = 'pending' }: { label: string; tone?: string }) { return <View style={[u.badge, { backgroundColor: tone === 'danger' ? '#FBEFF0' : tone === 'success' ? '#EAF5EE' : c.pale }]}><Icon name={tone === 'danger' ? 'alert' : tone === 'success' ? 'check' : 'clock'} size={13} color={tone === 'danger' ? c.red : tone === 'success' ? c.green : c.copperText} /><Text style={[u.badgeText, { color: tone === 'danger' ? c.red : tone === 'success' ? c.green : c.copperText }]}>{label}</Text></View>; }
function Meta({ label, value }: { label: string; value: string }) { return <View style={u.metaRow}><Text style={u.meta}>{label}</Text><Text style={u.metaValue}>{value}</Text></View>; }
function Steps({ group }: { group: string }) {
  const labels = group === 'account' ? ['Hesap bilgileri', 'Mesleki belgeler', 'Değerlendirme'] : group === 'extra' ? ['Gerekçe', 'Talep özeti', 'Karar görünümü'] : group === 'cancellation' ? ['Gerekçe', 'Sonuç bilgisi', 'İptal görünümü'] : ['Özet', 'Tasarım adımı', 'Sonuç görünümü'];
  return <View style={u.steps}>{labels.map((label, index) => <View key={label} style={u.step}><View style={[u.stepDot, index === 0 && { backgroundColor: c.copperText }]}><Text style={{ fontSize: 10, color: index === 0 ? 'white' : c.mid, fontWeight: '700' }}>{index + 1}</Text></View><Text style={u.stepText}>{label}</Text></View>)}</View>;
}
function EvidenceTile() {
  const [selected, setSelected] = useState(false);
  return <Pressable accessibilityRole="button" accessibilityLabel="Örnek kanıt alanını incele" onPress={() => setSelected(value => !value)} style={u.evidence}><Icon name="document" size={25} color={c.blue} /><Text style={u.linkTitle}>{selected ? 'örnek-kanıt.png · tasarım öğesi' : 'Kanıt / görsel alanı'}</Text><Text style={[u.meta, { textAlign: 'center' }]}>Yalnız yerel görünüm. Kamera, dosya veya sunucu erişimi yok.</Text></Pressable>;
}
function ChoiceList({ options, label }: { options: readonly string[]; label: string }) {
  const [selected, setSelected] = useState(options[0]);
  return <View style={{ gap: 8 }}><Text style={u.label}>{label}</Text>{options.map(option => <Pressable key={option} accessibilityRole="radio" accessibilityLabel={option} aria-checked={selected === option} onPress={() => setSelected(option)} style={[u.choice, selected === option && { borderColor: c.copper, backgroundColor: '#FFF8F2' }]}><View style={[u.radio, selected === option && { borderColor: c.copperText }]}>{selected === option ? <View style={u.radioDot} /> : null}</View><Text style={[s.text, { flex: 1, color: c.ink }]}>{option}</Text></Pressable>)}</View>;
}
function FormPanel({ screen }: { screen: StudioScreen }) {
  const draft = useContext(StudioDraft);
  const isAccount = screen.group === 'account';
  return <><Card><Steps group={screen.group} /><SectionTitle title={screen.title} icon={screen.icon} />{isAccount ? <Notice>Gerçek hesap veya kimlik bilgisi girmeyin. Kayıt, SMS ve e-posta gönderilmez.</Notice> : null}
    {screen.fields.map((field,index) => { const key = `${screen.group}:${index}:${field}`; const multiline = /notu|Açıklama|Gerekçe|açıklaması|Hizmet açıklaması/.test(field); const password = field.toLocaleLowerCase('tr').includes('şifre'); return <View key={key} style={{ gap: 7 }}><Text style={u.label}>{field}</Text><TextInput accessibilityLabel={field} value={draft.values[key] ?? ''} onChangeText={value => draft.put(key, value)} placeholder={field.includes('TL') ? 'Tutar girilmedi' : `${field} alanı`} placeholderTextColor={c.muted} secureTextEntry={password} autoCapitalize={field.includes('posta') ? 'none' : 'sentences'} keyboardType={/TL|kod|Telefon/.test(field) ? 'numeric' : field.includes('posta') ? 'email-address' : 'default'} multiline={multiline} style={[u.input, multiline && { minHeight: 104, textAlignVertical: 'top' }]} /></View>; })}
    {screen.group === 'cancellation' ? <ChoiceList label="İptal nedeni" options={['Zaman / müsaitlik sorunu', 'Acil durum', 'Ulaşım sorunu', 'Diğer']} /> : null}
    {screen.group === 'profile' ? <ChoiceList label="Meslek / uzmanlık görünümü" options={['Kombi servisi · örnek', 'Boya badana · örnek', 'Temizlik · örnek']} /> : null}
    {screen.group === 'support' ? <ChoiceList label="Destek konusu" options={['İş ve randevu', 'Hizmet sonrası / garanti', 'Finansal bilgi', 'Hesap ve belge']} /> : null}
    {['extra', 'support', 'profile', 'service'].includes(screen.group) ? <EvidenceTile /> : null}
  </Card><Notice>{screen.summary}</Notice></>;
}
function CalendarPanel() {
  const [period, setPeriod] = useState('Ay'), [day, setDay] = useState(17);
  return <><Card><View style={u.headingRow}><Text style={s.title}>Kasım 2026</Text><Badge label="Örnek takvim" /></View><View style={u.segment}>{['Gün', 'Hafta', 'Ay'].map(value => <Pressable key={value} accessibilityRole="tab" aria-selected={period === value} accessibilityLabel={value} onPress={() => setPeriod(value)} style={[u.segmentItem, period === value && { backgroundColor: c.mid }]}><Text style={{ color: period === value ? 'white' : c.mid, fontSize: 12, fontWeight: '600' }}>{value}</Text></Pressable>)}</View>
    <View style={u.calendar}>{['Pt', 'Sa', 'Ça', 'Pe', 'Cu', 'Ct', 'Pa'].map(value => <Text key={value} style={u.weekday}>{value}</Text>)}{Array.from({ length: 42 }, (_, index) => index < 6 || index >= 36 ? null : index - 5).map((value, index) => <Pressable key={`november-grid-${index + 1}`} disabled={value === null} accessibilityRole="button" accessibilityLabel={value === null ? 'Boş gün' : `${value} Kasım örnek gün`} onPress={() => value !== null && setDay(value)} style={[u.day, day === value && { backgroundColor: c.copperText }]}><Text style={{ color: day === value ? 'white' : c.mid, fontWeight: day === value ? '700' : '400' }}>{value}</Text></Pressable>)}</View>
    <Text style={u.meta}>Seçilen örnek gün: {day} Kasım · Bu takvim gerçek randevu kaydı değildir.</Text></Card><Card><SectionTitle title={`${day} Kasım · ${period} görünümü`} icon="calendar" /><LinkRow icon="clock" title="Örnek randevu kartı" subtitle="10:00 · yalnız yerleşim örneği" onPress={() => studioGo('appointments--randevu-detayi')} /></Card></>;
}
function LedgerPanel({ screen }: { screen: StudioScreen }) {
  const [period, setPeriod] = useState('Ay');
  return <><View style={u.balance}><View style={u.headingRow}><Text style={u.balanceLabel}>DOĞRULANMIŞ TUTAR</Text><Icon name="wallet" color={c.lightCopper} /></View><Text style={u.balanceAmount}>—</Text><Text style={{ color: '#DCE7F0', fontSize: 12, lineHeight: 18 }}>Gerçek bakiye veya hak ediş hesaplanmıyor.</Text></View><Card><View style={u.segment}>{['Gün', 'Hafta', 'Ay'].map(value => <Pressable key={value} accessibilityRole="tab" accessibilityLabel={`${value} kazanç görünümü`} aria-selected={period === value} onPress={() => setPeriod(value)} style={[u.segmentItem, period === value && { backgroundColor: c.mid }]}><Text style={{ color: period === value ? 'white' : c.mid, fontSize: 12 }}>{value}</Text></Pressable>)}</View><SectionTitle title={screen.title} icon="wallet" />{['Hizmet bedeli', 'Onaylı ek maliyet', 'Doğrulanacak kesinti', 'Net hak ediş'].map(label => <Meta key={label} label={label} value="—" />)}<Notice>Bilgilendirme görünümü. Bu ekranda kesinti veya ödeme hesabı yapılmaz.</Notice></Card></>;
}
function TimelinePanel({ group }: { group: string }) { return <Card><SectionTitle title="Süreç görünümü" icon="clock" />{(group === 'cancellation' ? ['İptal gerekçesi', 'Yetki ve sonuç kontrolü', 'İptal durumu', 'Finansal sonuç ayrı izlenir'] : ['İş ataması', 'Randevu planı', 'Hizmet süreci', 'Müşteri yanıtı / inceleme', 'Finansal sonuç']).map((label, index) => <View key={`${index}:${label}`} style={u.timelineRow}><View style={u.timelineMarker}><View style={u.timelineDot} />{index < 4 ? <View style={u.timelineLine} /> : null}</View><View style={{ flex: 1, gap: 4 }}><Text style={u.linkTitle}>{label}</Text><Text style={u.meta}>Örnek süreç görünümü · kayıt veya tarih gösterilmez</Text></View></View>)}</Card>; }
function DetailPanel({ screen }: { screen: StudioScreen }) {
  const finance = screen.group === 'refund' || screen.group === 'earnings';
  const [read, setRead] = useState(false);
  const content: Record<string, { title: string; rows: Array<[string, string]> }> = {
    account: { title: 'Başvuru ve hesap bilgisi', rows: [['Başvuru', 'GÖRSEL-01 · örnek'], ['Kimlik', 'Kişisel veri gösterilmez'], ['Doğrulama', 'Örnek adım görünümü'], ['Karar', 'Sunucu kararı okunmuyor']] },
    profile: { title: 'Profesyonel profil özeti', rows: [['Profil', 'Örnek usta profili'], ['Uzmanlık', 'Mesleki bilgi alanı'], ['Belge', 'Örnek belge görünümü'], ['Hizmet bölgesi', 'Bölge tercihi alanı']] },
    appointments: { title: 'Randevu özeti', rows: [['Randevu', 'GÖRSEL-01 · örnek'], ['Tarih', '17 Kasım 2026 · örnek'], ['Saat', '10:00 · tasarım örneği'], ['Hizmet', 'Örnek servis kapsamı']] },
    extra: { title: 'Ek maliyet inceleme özeti', rows: [['İlgili iş', 'GÖRSEL-01 · örnek'], ['Talep edilen fark', '—'], ['Gerekçe', 'İlave kapsam alanı · örnek'], ['Kararlar', 'Müşteri ve yönetici ayrı izlenir']] },
    cancellation: { title: 'İptal ve etki özeti', rows: [['Atama', 'GÖRSEL-01 · örnek'], ['Gerekçe', 'Örnek gerekçe alanı'], ['Ücret / puan', 'Sunucu kararı gerekli'], ['Finans sonucu', 'Atama durumundan ayrı']] },
    support: { title: 'Destek ve hizmet sonrası dosyası', rows: [['Dosya', 'GÖRSEL-01 · örnek'], ['Konu', screen.title], ['İlgili iş', 'Örnek servis kapsamı'], ['Kanıt', 'Yerel görsel alanı']] },
    notifications: { title: 'Bildirim içeriği', rows: [['Başlık', screen.title], ['İlgili kayıt', 'GÖRSEL-01 · örnek'], ['Zaman', 'Tarih alanı · örnek'], ['Okunma görünümü', read ? 'Okundu · yalnız yerel' : 'Okunmamış · yalnız yerel']] },
  };
  const info = content[screen.group] ?? { title: finance ? 'Ustaya açık finansal bilgi' : 'Örnek servis kapsamı', rows: [['Kayıt', 'GÖRSEL-01 · örnek'], ['Hizmet', 'Kombi servis kapsamı · örnek'], ['Konum', 'Yetkili bölge alanı · örnek'], [finance ? 'Tutar' : 'Randevu', finance ? '—' : 'Tarih / saat yerleşimi']] };
  return <><Card><View style={u.headingRow}><Badge label="ÖRNEK GÖRÜNÜM" /><Icon name={screen.icon} color={c.mid} /></View><SectionTitle title={info.title} icon={screen.icon} />{info.rows.map(([label,value],index)=><Meta key={`${index}:${label}`} label={label} value={value} />)}
    {finance ? <Notice danger>Bu bölüm yalnız okunur. Usta müşteri iadesi veya yönetici finans kararı veremez.</Notice> : null}
    {screen.backendStatus ? <Notice>Kaynak sözleşme alanı: {screen.backendStatus}. Bu senaryoda canlı durum okunmuyor.</Notice> : <Notice>Bu başlık görsel akış ihtiyacıdır; bağımsız bir backend durumu olarak tanımlanmıyor.</Notice>}
    {screen.group === 'notifications' ? <Action title={read ? 'Okunmamış görünümüne dön' : 'Okundu görünümünü incele'} onPress={()=>setRead(value=>!value)} secondary /> : null}
    {screen.group === 'support' ? <EvidenceTile /> : null}
  </Card>{screen.group === 'service' || screen.group === 'jobs' || screen.group === 'cancellation' ? <TimelinePanel group={screen.group} /> : null}</>;
}
function ListPanel({ screen }: { screen: StudioScreen }) {
  const siblings = studioScreens.filter(item => item.group === screen.group && item.key !== screen.key).slice(0, 4);
  return <><Card><SectionTitle title={screen.title} icon={screen.icon} /><Text style={s.text}>Aşağıdaki öğeler deterministik tasarım senaryolarıdır; gerçek kayıt veya bildirim değildir.</Text>{siblings.map((item, index) => <LinkRow key={item.key} title={item.title} subtitle={`Örnek satır ${index + 1} · tasarım görünümü`} icon={item.icon} onPress={() => studioGo(item.key)} />)}</Card></>;
}
function ContactPanel({ screen }: { screen: StudioScreen }) { return <><Card><SectionTitle title="İşe bağlı iletişim" icon="message" /><Meta label="İş" value="GÖRSEL-01 · örnek" /><View style={u.contact}><Icon name="lock" size={28} color={c.mid} /><Text style={s.title}>+90 ••• ••• •• ••</Text><Text style={[s.text, { textAlign: 'center' }]}>Gerçek iletişim bilgisi yok. Yetki doğrulanmadan kişi bilgisi gösterilmez.</Text></View><Notice danger>{screen.summary}</Notice></Card><Card><Text style={s.title}>Güvenli iletişim alanı</Text><Text style={s.text}>Arama veya canlı mesajlaşma servisi başlatılmaz. İş kapandıktan sonraki erişim yalnız mevcut yetki sözleşmesiyle doğrulanabilir.</Text></Card></>; }
function StatusPanel({ screen }: { screen: StudioScreen }) {
  const { width } = useWindowDimensions();
  const image = statusArt[screen.art as keyof typeof statusArt] ?? statusArt.review;
  return <Card><View style={u.statusBody}><Image testID="studio-status-art" source={image} resizeMode="contain" style={{ width: Math.min(width - 88, 250), height: 168 }} /><Badge label="ÖRNEK DURUM GÖRÜNÜMÜ" tone={screen.tone} />{screen.tone === 'loading' || screen.title === 'Yükleniyor' ? <ActivityIndicator color={c.blue} accessibilityLabel="Yükleniyor tasarım görünümü" /> : null}<Text accessibilityRole="header" style={u.statusTitle}>{screen.title}</Text><Text style={[s.text, { textAlign: 'center' }]}>{screen.summary}</Text><View style={u.skeleton}><View style={u.skeletonLine} /><View style={[u.skeletonLine, { width: '70%' }]} /></View><Notice>Sonuç örneği seçilmiştir. Bir işlem gönderilmedi; başarı, iade, ödeme veya hesap kararı kaydedilmedi.</Notice></View></Card>;
}
export function StudioScenario() {
  const { screen: key, domain } = useLocalSearchParams<{ screen: string; domain?: string }>();
  const [confirm, setConfirm] = useState(false), [ack, setAck] = useState(false);
  if (!__DEV__) return <Redirect href="/login" />;
  const screen = studioByKey.get(key);
  if (!screen) return <Redirect href="/studio" />;
  const context = studioGroups.find(group => group.key === domain);
  const contextGroup = context?.key ?? screen.group;
  const advance = () => { if (screen.next) studioGo(screen.next); else groupHome(contextGroup); };
  const art = domainArt[screen.group];
  return <Frame title={screen.title} group={context ? `${context.title} · Durum tasarımı` : screen.groupTitle} icon={screen.icon} active={tabFor(contextGroup)}>
    <View testID={`studio-screen-${screen.key}`} style={{ gap: 16 }}>
      {screen.kind !== 'status' ? <View style={u.intro}><View style={{ flex: 1, gap: 8 }}><Badge label="YALNIZ TASARIM" /><Text style={u.introText}>{screen.summary}</Text></View><Image source={art} resizeMode="contain" style={{ width: 66, height: 66 }} /></View> : null}
      {screen.kind === 'form' ? <FormPanel screen={screen} /> : screen.kind === 'calendar' ? <CalendarPanel /> : screen.kind === 'ledger' ? <LedgerPanel screen={screen} /> : screen.kind === 'timeline' ? <TimelinePanel group={screen.group} /> : screen.kind === 'list' ? <ListPanel screen={screen} /> : screen.kind === 'contact' ? <ContactPanel screen={screen} /> : screen.kind === 'status' ? <StatusPanel screen={screen} /> : <DetailPanel screen={screen} />}
      {screen.kind === 'decision' ? <Notice>Onay alanı yalnız tasarım içindir. Sunucuya kabul, ret, iptal veya tamamlama isteği gönderilmez.</Notice> : null}
      {screen.group === 'state' && /İnternet|Sunucu|gerçekleştirilemedi|Tekrar dene|ulaşılamıyor/.test(screen.title) ? <Action title="Tasarım görünümünü yenile" icon="refresh" secondary onPress={()=>router.replace({pathname:'/studio/[screen]',params:{screen:screen.key,...(domain?{domain}:{})}})} /> : null}
      <Action title={screen.kind === 'decision' ? 'Onay görünümünü incele' : screen.group === 'refund' || screen.group === 'earnings' ? 'Sonraki bilgi görünümü' : 'Sonraki tasarım adımı'} onPress={() => screen.kind === 'decision' ? setConfirm(true) : advance()} />
      <View style={u.related}><Text style={u.label}>İlgili tasarım yolları</Text>{screen.related.map(key => { const item = studioByKey.get(key)!; return <LinkRow key={key} title={item.title} icon={item.icon} onPress={() => studioGo(key)} />; })}<LinkRow title="Bu bölümün tüm senaryoları" icon="document" onPress={() => groupHome(contextGroup)} /><LinkRow title="Boş / hata / yükleniyor görünümleri" icon="info" onPress={() => groupHome('state')} /></View>
    </View>
    <Modal visible={confirm} transparent animationType="slide" onRequestClose={() => setConfirm(false)}><View style={u.modalOverlay}><View style={u.sheet}><View style={u.sheetHandle} /><SectionTitle title="Tasarım onay alanı" icon="shield" /><Text style={s.text}>{screen.title} için onay yerleşimi. Gerçek işlem yapılmaz.</Text><Pressable accessibilityRole="checkbox" accessibilityLabel="Tasarım önizlemesi olduğunu anlıyorum" aria-checked={ack} onPress={() => setAck(value => !value)} style={u.choice}><Icon name={ack ? 'check' : 'document'} size={20} /><Text style={[s.text, { flex: 1 }]}>Bu görünümün yalnız tasarım olduğunu anlıyorum.</Text></Pressable><Pressable disabled={!ack} accessibilityRole="button" accessibilityState={{ disabled: !ack }} onPress={() => { setConfirm(false); advance(); }} style={[s.action, !ack && { opacity: .45 }]}><Text style={s.actionText}>Sonraki tasarım görünümü</Text></Pressable><Action title="Kapat" secondary onPress={() => setConfirm(false)} /></View></View></Modal>
  </Frame>;
}
export function StudioCatalog() {
  const { group } = useLocalSearchParams<{ group?: string }>();
  const [query, setQuery] = useState('');
  if (!__DEV__) return <Redirect href="/login" />;
  const rows = studioScreens.filter(screen => (!group || screen.group === group) && screen.title.toLocaleLowerCase('tr').includes(query.toLocaleLowerCase('tr')));
  return <Frame title="Tasarım Akışları" group="GELİŞTİRME ÖNİZLEMESİ" icon="document" active={tabFor(group ?? 'account')}><Notice>Bu katalog yalnız geliştirme önizlemesidir. Gerçek hesap, hizmet, ödeme veya bildirim işlemi içermez.</Notice><TextInput accessibilityLabel="Tasarım ekranı ara" placeholder="Ekran veya durum ara" value={query} onChangeText={setQuery} style={u.input} /><ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}><Pressable accessibilityRole="button" onPress={() => router.replace('/studio')} style={u.chip}><Text style={u.chipText}>Tümü</Text></Pressable>{studioGroups.map(item => <Pressable key={item.key} accessibilityRole="button" accessibilityLabel={item.title} onPress={() => router.replace({ pathname: '/studio', params: { group: item.key } })} style={[u.chip, group === item.key && { backgroundColor: c.mid }]}><Text style={[u.chipText, group === item.key && { color: 'white' }]}>{item.title}</Text></Pressable>)}</ScrollView><Card><SectionTitle title="Uçtan uca hizmet akışı" icon="work" /><Text style={s.text}>Teklif → randevu → saha süreci → tamamlama → hak ediş. Yan yollar ayrı; görsel senaryolar işlem sonucu üretmez.</Text><Action title="Hizmet akışını incele" onPress={() => studioGo(servicePreviewChain[0])} /></Card><Text style={u.label}>{rows.length} tasarım ekranı</Text><View style={u.related}>{rows.map(item => <LinkRow key={item.key} title={item.title} subtitle={`${item.groupTitle} · ${item.contract === 'verified-source' ? 'kaynak durumu referanslı' : 'yalnız görsel senaryo'}`} icon={item.icon} onPress={() => studioGo(item.key)} />)}</View></Frame>;
}
const groupMap: Record<string, string> = { islerim: 'jobs', randevularim: 'appointments', kazanc: 'earnings', ayarlar: 'profile', profilim: 'profile', belgeler: 'profile', destek: 'support', sikayetlerim: 'support', 'diger-ayarlar': 'profile', bildirimler: 'notifications', 'is-detayi': 'jobs', 'odeme-gecmisi': 'earnings', guvenlik: 'account' };
export function LegacyPreviewBody({ page }: { page: string }) {
  const [values,setValues] = useState<Record<string,string>>({});
  return <StudioDraft.Provider value={{values,put:(key,value)=>setValues(old=>({...old,[key]:value}))}}><LegacyPreviewContent page={page} /></StudioDraft.Provider>;
}
function LegacyPreviewContent({ page }: { page: string }) {
  const group = groupMap[page] ?? 'jobs';
  const rows = studioScreens.filter(item => item.group === group);
  const [localTab, setLocalTab] = useState('Özet');
  const base = rows[0];
  if (page === 'ayarlar') return <><View style={u.related}>{[['Profilim','user','profilim'],['Kazançlarım','wallet','kazanc'],['Destek Merkezi','headset','destek'],['Şikâyetlerim','message','sikayetlerim'],['Diğer Ayarlar','settings','diger-ayarlar']].map(([label,icon,target]) => <LinkRow key={label} title={label} icon={icon as IconName} onPress={() => router.push(`/preview/${target}` as '/preview/home')} />)}</View><Action title="Bütün hesap ve profil tasarımları" onPress={() => groupHome('profile')} /></>;
  return <><View style={u.segment}>{['Özet','Akışlar','Durumlar'].map(value => <Pressable key={value} accessibilityRole="tab" accessibilityLabel={`${value} tasarım bölümü`} aria-selected={localTab===value} onPress={() => setLocalTab(value)} style={[u.segmentItem,localTab===value&&{backgroundColor:c.mid}]}><Text style={{color:localTab===value?'white':c.mid,fontSize:12}}>{value}</Text></Pressable>)}</View>
    {localTab==='Özet' ? page==='randevularim' ? <CalendarPanel /> : page==='kazanc'||page==='odeme-gecmisi' ? <LedgerPanel screen={{...base,title:page==='kazanc'?'Kazanç özeti':'Ödeme geçmişi'}} /> : page==='profilim'||page==='belgeler'||page==='guvenlik' ? <FormPanel screen={{...base,kind:'form',title:page==='belgeler'?'Mesleki belgeler':page==='guvenlik'?'Hesap ve güvenlik':'Profesyonel profil',fields:page==='guvenlik'?['E-posta (örnek)','Şifre değişikliği görünümü']:page==='belgeler'?['Belge adı','Uzmanlık alanı']:['Ad soyad (örnek)','Meslek / uzmanlık','Hizmet bölgesi']}} /> : page==='is-detayi' ? <DetailPanel screen={{...base,title:'İş detayı'}} /> : <ListPanel screen={base} /> : null}
    {localTab==='Akışlar' ? <View style={u.related}>{rows.map(item=><LinkRow key={item.key} title={item.title} icon={item.icon} onPress={()=>studioGo(item.key)} />)}</View> : null}
    {localTab==='Durumlar' ? <View style={u.related}>{visualStates.map(item=><LinkRow key={item.key} title={item.title} icon="info" onPress={()=>studioGo(item.key,group)} />)}</View> : null}
    <Action title="Bölümün bütün tasarım akışları" onPress={() => groupHome(group)} /><Notice>Bu bölümdeki örnekler tasarım senaryolarıdır; gerçek kayıt veya işlem yoktur.</Notice></>;
}
const u = StyleSheet.create({
  ribbon:{flexDirection:'row',alignItems:'center',justifyContent:'center',gap:6,backgroundColor:'#FCF1E8',paddingVertical:3,paddingHorizontal:8},ribbonText:{fontSize:9,lineHeight:14,color:c.copperText,fontWeight:'600'},inspectorButton:{width:32,height:28,borderRadius:9,alignItems:'center',justifyContent:'center',backgroundColor:'#FFFFFF88'},
  hero:{paddingHorizontal:16,paddingBottom:18,borderBottomLeftRadius:24,borderBottomRightRadius:24,overflow:'hidden',backgroundColor:c.mid},heroTop:{flexDirection:'row',alignItems:'center',gap:8},back:{width:34,height:44,justifyContent:'center',alignItems:'center'},catalogButton:{marginLeft:'auto',width:34,height:44,alignItems:'center',justifyContent:'center'},heroCopy:{flexDirection:'row',alignItems:'center',gap:10,marginTop:18},eyebrow:{fontSize:9,lineHeight:14,letterSpacing:1,color:'#E4D5C7'},heroTitle:{fontSize:22,lineHeight:28,fontWeight:'700',color:'white',letterSpacing:-.4},heroIcon:{width:45,height:45,borderRadius:15,backgroundColor:'#FFFFFF12',alignItems:'center',justifyContent:'center'},
  body:{padding:16,paddingBottom:32,gap:16},notice:{flexDirection:'row',alignItems:'flex-start',gap:8,padding:12,borderRadius:14,backgroundColor:'#EDF3F8'},noticeText:{flex:1,fontSize:11,lineHeight:17,color:c.muted},label:{fontSize:13,lineHeight:19,fontWeight:'700',color:c.ink},meta:{fontSize:11,lineHeight:17,color:c.muted},metaRow:{flexDirection:'row',alignItems:'flex-start',justifyContent:'space-between',gap:16,paddingVertical:10,borderBottomWidth:1,borderColor:'#EDF0F4'},metaValue:{flex:1,textAlign:'right',fontSize:12,lineHeight:18,color:c.ink,fontWeight:'600'},
  related:{backgroundColor:'white',borderRadius:22,padding:12,gap:2,borderWidth:1,borderColor:'#E5EAF0'},link:{flexDirection:'row',alignItems:'center',gap:10,paddingVertical:13,paddingHorizontal:2,minHeight:66,borderBottomWidth:1,borderColor:'#F0F3F7'},linkTitle:{fontSize:14,lineHeight:20,fontWeight:'600',color:c.ink,letterSpacing:-.2},tile:{width:37,height:37,borderRadius:12,backgroundColor:c.bluePale,alignItems:'center',justifyContent:'center'},
  badge:{flexDirection:'row',alignItems:'center',gap:5,paddingHorizontal:9,paddingVertical:6,borderRadius:10,alignSelf:'flex-start'},badgeText:{fontSize:9,lineHeight:13,fontWeight:'700'},intro:{flexDirection:'row',gap:12,alignItems:'center',paddingHorizontal:2},introText:{fontSize:11,lineHeight:17,color:c.muted},headingRow:{flexDirection:'row',justifyContent:'space-between',gap:10,alignItems:'center'},
  steps:{flexDirection:'row',gap:6,paddingBottom:5},step:{flex:1,alignItems:'center',gap:6},stepDot:{width:23,height:23,borderRadius:12,backgroundColor:c.bluePale,alignItems:'center',justifyContent:'center'},stepText:{fontSize:9,lineHeight:13,textAlign:'center',color:c.muted},input:{minHeight:52,borderWidth:1,borderColor:c.line,borderRadius:14,padding:13,fontSize:14,color:c.ink,backgroundColor:'white'},choice:{minHeight:50,flexDirection:'row',alignItems:'center',gap:10,padding:12,borderWidth:1,borderColor:c.line,borderRadius:14},radio:{width:18,height:18,borderWidth:1.5,borderColor:c.line,borderRadius:9,alignItems:'center',justifyContent:'center'},radioDot:{width:8,height:8,borderRadius:4,backgroundColor:c.copperText},evidence:{borderWidth:1,borderStyle:'dashed',borderColor:'#A9BCCB',borderRadius:16,padding:18,alignItems:'center',gap:8,backgroundColor:'#F7FAFC'},
  segment:{flexDirection:'row',padding:3,borderRadius:16,backgroundColor:'#E9EDF3'},segmentItem:{flex:1,minWidth:0,minHeight:38,borderRadius:13,alignItems:'center',justifyContent:'center'},calendar:{flexDirection:'row',flexWrap:'wrap'},weekday:{width:'14.2857%',textAlign:'center',fontSize:10,color:c.muted,paddingVertical:8},day:{width:'14.2857%',height:35,borderRadius:12,alignItems:'center',justifyContent:'center'},balance:{backgroundColor:c.mid,borderRadius:22,padding:24,gap:14},balanceLabel:{fontSize:11,letterSpacing:1,color:'#E7E4DE',fontWeight:'600'},balanceAmount:{fontSize:44,color:c.lightCopper,fontWeight:'700'},
  timelineRow:{flexDirection:'row',gap:10,minHeight:60},timelineMarker:{width:16,alignItems:'center'},timelineDot:{width:10,height:10,borderRadius:5,borderWidth:2,borderColor:c.copper,backgroundColor:'white',marginTop:5},timelineLine:{width:1,flex:1,backgroundColor:c.line,marginTop:5},contact:{alignItems:'center',gap:12,paddingVertical:16},statusBody:{alignItems:'center',gap:16},statusTitle:{fontSize:23,lineHeight:30,color:c.ink,fontWeight:'700',letterSpacing:-.4,textAlign:'center'},skeleton:{width:'100%',gap:8,padding:14,backgroundColor:'#F7F9FC',borderRadius:13},skeletonLine:{height:7,width:'90%',backgroundColor:'#E4EAF0',borderRadius:4},
  chip:{paddingHorizontal:12,paddingVertical:9,borderRadius:15,backgroundColor:'#E9EDF3'},chipText:{fontSize:11,color:c.mid,fontWeight:'600'},modalOverlay:{flex:1,backgroundColor:'#001F4177',justifyContent:'flex-end'},sheet:{backgroundColor:'white',borderTopLeftRadius:26,borderTopRightRadius:26,padding:22,paddingBottom:34,gap:16},sheetHandle:{width:42,height:4,borderRadius:2,backgroundColor:c.line,alignSelf:'center',marginBottom:4},
});
