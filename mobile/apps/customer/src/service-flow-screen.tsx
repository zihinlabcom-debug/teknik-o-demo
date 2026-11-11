import React, { useRef, useState } from 'react';
import { ActivityIndicator, Image as NativeImage, Pressable, ScrollView, Text, View } from 'react-native';
import { Image } from 'expo-image';
import { router, useLocalSearchParams } from 'expo-router';
import { useCustomer } from './context';
import { homePhotos } from './assets';
import { c, go, Icon } from './design';
import { BoilerChatScreen } from './boiler-chat-screen';
import type { FlowScreen, RequestItem } from './model';
import { carpetProducts, upholsteryProducts, fieldsFor, missingFields, quantitiesValid, toggleExtra, serviceNames, serviceId, serviceAvailable, canSchedule, serviceDate, validSchedule, previewRequest, statusLabels, mayShowCancel, type Draft, type ServiceId, type FormField } from './service-flow-presentation';
import { ServiceShell, ServiceButton, ServiceCard, ServiceTitle, ServiceBody, ServiceField, ServiceChoice, IntegrationNote, u } from './service-flow-ui';

const photoKey = { boiler: 'boiler', painting: 'painting', cleaning: 'cleaning', sofa_cleaning: 'sofa', carpet_cleaning: 'carpet' } as const;
const initialStage = (screen: FlowScreen) => screen === 'assessment' ? 'details' : screen === 'service' ? 'type' : screen;
export function ServiceFlowScreen({ screen }: { screen: FlowScreen }) {
  const data = useCustomer(), params = useLocalSearchParams<{ category?: string; id?: string; mode?: string; state?: string }>();
  const [stage, setStage] = useState(initialStage(screen)), [subtype, setSubtype] = useState('Ev Temizliği');
  const [draft, setDraft] = useState<Draft>({}), [counts, setCounts] = useState<Record<string, number>>({}), [error, setError] = useState('');
  const [schedule, setSchedule] = useState(''), [date, setDate] = useState('');
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null), id = serviceId(params.category);
  const update = (key: string, value: string) => setDraft(current => ({ ...current, [key]: value }));
  function next(value: string) { setError(''); setStage(value); scroll.current?.scrollTo({ y: 0, animated: false }); }
  if (screen === 'soon') return <SoonScreen />;
  if (screen === 'request') {
    const fixture = params.mode === 't122-preview' ? previewRequest(data.preview, params.state, params.category) : null;
    const request = fixture ?? data.requests.find(item => item.id === params.id);
    return <RequestScreen request={request} />;
  }
  if (stage === 'created') return <CreatedScreen id={id} preview={data.preview} date={date} />;
  if (data.loading) return <ServiceShell title="Hizmet Bilgileri"><ActivityIndicator color={c.copper} /><ServiceBody>Hizmet kataloğu yükleniyor…</ServiceBody></ServiceShell>;
  if (data.error) return <ServiceShell title="Hizmet Bilgileri"><IntegrationNote>Hizmet bilgileri okunamadı. Bağlantınızı kontrol edin; fiyat veya talep oluşturulmadı.</IntegrationNote><ServiceButton label="Kategorilere Dön" secondary onPress={() => router.replace('/kategori')} /></ServiceShell>;
  if (!id || !serviceAvailable(id, data.categories)) return <ServiceShell title="Hizmet kullanılamıyor"><IntegrationNote>Bu hizmet mevcut katalogda kullanıma açık değil. Hizmet veya fiyat oluşturulmadı.</IntegrationNote><ServiceButton label="Kategorilere Dön" onPress={() => router.replace('/kategori')} /></ServiceShell>;
  if (id === 'boiler' && (stage === 'type' || stage === 'details' || stage === 'diagnosis')) return <BoilerChatScreen onPrice={() => next('price')} />;
  const fields = fieldsFor(id, draft, subtype);
  const validation = () => id === 'sofa_cleaning' || id === 'carpet_cleaning' ? quantitiesValid(id, counts, draft) ? [] : ['Ürün adetleri ve gerekli m² ölçüleri'] : missingFields(fields, draft);
  function review() { const missing = validation(); if (missing.length) { setError('Lütfen tamamlayın: ' + missing.join(', ')); return; } next('price'); }
  const title = stage === 'price' ? 'Fiyat Özeti' : stage === 'schedule' ? 'Randevu Seçimi' : stage === 'details' ? id === 'painting' ? 'Duvar Boyama' : id === 'cleaning' ? subtype : serviceNames[id] : serviceNames[id];
  function back() { if (stage === 'schedule') next('price'); else if (stage === 'price') next(id === 'boiler' ? 'diagnosis' : 'details'); else if (stage === 'details') next('type'); else router.canGoBack() ? router.back() : router.replace('/kategori'); }
  return <ServiceShell title={title} back={back} scrollRef={scroll} illustration={stage === 'type' || stage === 'price' ? <Image source={homePhotos[photoKey[id]]} contentFit="cover" accessibilityLabel={serviceNames[id] + ' hizmet görseli'} style={u.heroPhoto} /> : undefined}>
    {!data.preview && <IntegrationNote>Mobil değerlendirme ve talep oluşturma bağlantısı henüz hazır değil. Seçimleriniz gönderilmez; fiyat veya talep oluşturulmaz.</IntegrationNote>}
    {stage === 'type' && <>
      <ServiceTitle>Nasıl yardımcı olabiliriz?</ServiceTitle>
      {id === 'painting' ? <>
        <ServiceChoice label="Duvar Boyama" detail="Komple ev veya belirli odalar; duvar ve tavan seçenekleri" icon="home" onPress={() => next('details')} />
        {['Dış Cephe Boya', 'Ofis Boya Badana', 'Tek Oda Boyama'].map(label => <ServiceChoice key={label} label={label} detail={label === 'Tek Oda Boyama' ? 'Belirli oda seçimi Duvar Boyama içinde yapılır.' : 'Ayrı hizmet olarak mevcut web akışında doğrulanmadı.'} disabled icon="tool" />)}
      </> : id === 'cleaning' ? <>{['Ev Temizliği', 'Apartman Temizliği'].map(label => <ServiceChoice key={label} label={label} detail={label === 'Ev Temizliği' ? 'Alan, odalar ve ek işler' : 'Kat, daire ve ortak alan bilgileri'} icon="home" onPress={() => { setSubtype(label); setDraft({}); next('details'); }} />)}</> : <ServiceChoice label={id === 'sofa_cleaning' ? 'Koltuk / Yatak Yıkama' : 'Halı, Perde ve Ev Tekstili Yıkama'} detail={id === 'sofa_cleaning' ? 'Yıkanacak ürünleri ve adetleri seçin.' : 'Her halı ve perde için ayrı m² bilgisi girin.'} icon="spark" onPress={() => next('details')} />}
      <ServiceCard><View style={u.summaryRow}>{[['shield', 'Açık kapsam'], ['lock', 'Güvenli süreç'], ['clipboard', 'Talep takibi']].map(([icon, text]) => <View key={text} style={{ flex: 1, alignItems: 'center', gap: 9 }}><Icon name={icon} color={c.copperText} size={25} /><Text style={[u.small, { textAlign: 'center' }]}>{text}</Text></View>)}</View></ServiceCard>
    </>}
    {stage === 'details' && <>
      <ServiceTitle>{id === 'painting' ? 'Alan Bilgileri' : id === 'cleaning' ? 'Hizmet Bilgileri' : 'Ürünleri Seçin'}</ServiceTitle>
      {id === 'sofa_cleaning' || id === 'carpet_cleaning' ? <>
        <ServiceBody>{id === 'sofa_cleaning' ? 'Her ürün için 0–100 adet seçebilirsiniz.' : 'Halı ve perdelerde her ürünün ayrı alanı gerekir. Yorgan ve battaniye adetle seçilir.'}</ServiceBody>
        {(id === 'sofa_cleaning' ? upholsteryProducts : carpetProducts).map(product => {
          const count = counts[product.key] ?? 0;
          return <ServiceCard key={product.key}><View style={[u.summaryRow, { alignItems: 'center' }]}><Text style={[u.label, { flex: 1 }]}>{product.label}</Text><View style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}><QuantityButton label={product.label + ' azalt'} minus disabled={count === 0} onPress={() => setCounts(v => ({ ...v, [product.key]: Math.max(0, count - 1) }))} /><Text style={u.label}>{count}</Text><QuantityButton label={product.label + ' artır'} disabled={count === 100} onPress={() => setCounts(v => ({ ...v, [product.key]: Math.min(100, count + 1) }))} /></View></View>
            {'unit' in product && product.unit === 'm2' && Array.from({ length: count }, (_, index) => <ServiceField key={index} label={`${product.label} ${index + 1}. ürün m²`} keyboardType="decimal-pad" value={draft[`${product.key}_${index}`] ?? ''} onChangeText={value => update(`${product.key}_${index}`, value)} />)}
          </ServiceCard>;
        })}
      </> : fields.map(field => <DraftField key={field.key} field={field} value={draft[field.key] ?? ''} onChange={value => update(field.key, value)} />)}
      {id === 'painting' && draft.repair === 'Ciddi sıva / derin hasar var' && <IntegrationNote>Ciddi yüzey hasarında mevcut web akışı manuel incelemeye geçer. Otomatik fiyat sunulmaz.</IntegrationNote>}
      {id === 'painting' && <IntegrationNote>Mobil renk kataloğu henüz bağlı değil. Webdeki elle marka ve renk kodu seçimi gösterilir; renk önizlemesi üretilmez.</IntegrationNote>}
      {error ? <Text accessibilityRole="alert" style={{ color: c.red, lineHeight: 21 }}>{error}</Text> : null}
      <ServiceButton label="Devam Et" onPress={review} />
    </>}
    {stage === 'price' && <>
      <ServiceCard tint><ServiceBody center>Maks. Ödeyeceğiniz Fiyat</ServiceBody><Text testID="service-price-empty" style={{ color: c.copperText, fontSize: 27, lineHeight: 34, fontWeight: '700', textAlign: 'center' }}>Henüz hesaplanmadı</Text><ServiceBody center>Doğrulanmış fiyat teklifi bekleniyor.</ServiceBody></ServiceCard>
      <ServiceCard><ServiceTitle>Hizmet kapsamı</ServiceTitle><SummaryRow label="Hizmet" value={serviceNames[id]} />
        {id === 'cleaning' && <SummaryRow label="Hizmet türü" value={subtype} />}
        {fields.filter(field => draft[field.key]).map(field => <SummaryRow key={field.key} label={field.label} value={draft[field.key].replace(/\|/g, ', ')} />)}
        {Object.entries(counts).filter(([, value]) => value > 0).map(([key, value]) => <SummaryRow key={key} label={[...upholsteryProducts, ...carpetProducts].find(p => p.key === key)?.label ?? key} value={value + ' adet'} />)}
        {id === 'boiler' && <ServiceBody>Doğrulanmış teşhis sonucu bulunmuyor.</ServiceBody>}
      </ServiceCard>
      <IntegrationNote>Mobil uygulama sunucu teklifini ve geçerliliğini henüz doğrulayamıyor. Tutar, maksimum fiyat garantisi veya hizmet garantisi oluşturulmadı.</IntegrationNote>
      <ServiceButton label="Devam Et" disabled />
      {data.preview && <ServiceButton label="Randevu Tasarımını İncele" secondary onPress={() => next('schedule')} />}
    </>}
    {stage === 'schedule' && <>
      <ServiceTitle>Hizmeti ne zaman almak istersiniz?</ServiceTitle>
      <ServiceChoice label="Hemen" detail="Müsaitlik doğrulanmadan hizmet saati kesinleşmez." selected={schedule === 'immediate'} icon="clock" onPress={() => { setSchedule('immediate'); setDate(''); }} />
      <ServiceChoice label="Randevulu" detail={canSchedule(id) ? 'Yarından başlayarak en fazla 7 gün sonrası.' : 'Kombi için mevcut web sisteminde tarih seçimi yok.'} selected={schedule === 'scheduled'} icon="calendar" disabled={!canSchedule(id)} onPress={() => setSchedule('scheduled')} />
      {schedule === 'scheduled' && <ServiceCard><ServiceTitle>Randevu tarihi</ServiceTitle><View style={u.chips}>{Array.from({ length: 7 }, (_, i) => serviceDate(i + 1)).map(value => <Chip key={value} label={new Intl.DateTimeFormat('tr-TR', { day: 'numeric', month: 'short', timeZone: 'Europe/Istanbul' }).format(new Date(value + 'T12:00:00Z'))} selected={date === value} onPress={() => setDate(value)} />)}</View><ServiceBody>Seçtiğiniz tarih bir tercihtir; uygunluk veya kesin randevu anlamına gelmez.</ServiceBody></ServiceCard>}
      <ServiceCard><SummaryRow label="Randevu saati" value="Saat aralığı seçimi mevcut web akışında yok" /><SummaryRow label="Hizmet adresi" value="Doğrulanmış adres bağlantısı bekleniyor" /></ServiceCard>
      <IntegrationNote>Geçerli sunucu değerlendirmesi ve güvenli mobil talep oluşturma bağlantısı bulunmadığından talep gönderilemez.</IntegrationNote>
      <ServiceButton label="Talep Oluştur" disabled />
      {data.preview && <ServiceButton label="Sentetik Başarı Ekranını İncele" secondary disabled={!validSchedule(id, schedule, date)} onPress={() => { if (validSchedule(id, schedule, date)) next('created'); }} />}
    </>}
  </ServiceShell>;
}

function Chip({ label, selected, onPress }: { label: string; selected: boolean; onPress: () => void }) { return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected }} onPress={onPress} style={[u.chip, selected && u.chipSelected]}><Text style={[u.small, { color: selected ? c.copperText : c.ink }]}>{label}</Text></Pressable>; }
function DraftField({ field, value, onChange }: { field: FormField; value: string; onChange: (value: string) => void }) {
  return <ServiceCard>{field.options ? <><Text style={u.label}>{field.label}</Text><View style={u.chips}>{field.options.map(option => <Chip key={option.value} label={option.label} selected={field.key === 'extras' ? value.split('|').includes(option.value) : value === option.value} onPress={() => onChange(field.key === 'extras' ? toggleExtra(value, option.value) : option.value)} />)}</View></> : <ServiceField label={field.label} value={value} maxLength={field.min !== undefined ? 18 : 80} keyboardType={field.min !== undefined ? field.integer ? 'number-pad' : 'decimal-pad' : 'default'} onChangeText={onChange} placeholder={field.min !== undefined ? 'Değer girin' : 'Bilginizi yazın'} />}{field.hint && <Text style={u.small}>{field.hint}</Text>}</ServiceCard>;
}
function QuantityButton({ label, minus, disabled, onPress }: { label: string; minus?: boolean; disabled: boolean; onPress: () => void }) { return <Pressable accessibilityRole="button" accessibilityLabel={label} disabled={disabled} accessibilityState={{ disabled }} onPress={onPress} style={[u.chip, { width: 44, alignItems: 'center', paddingHorizontal: 0 }, disabled && { opacity: .4 }]}>{minus ? <Text style={{ color: c.ink, fontSize: 20 }}>−</Text> : <Icon name="plus" size={17} />}</Pressable>; }
function SummaryRow({ label, value }: { label: string; value: string }) { return <View style={u.summaryRow}><Text style={[u.small, { flex: 1 }]}>{label}</Text><Text style={[u.label, { flex: 1, textAlign: 'right', fontSize: 13 }]}>{value}</Text></View>; }

function CreatedScreen({ id, preview, date }: { id: ServiceId | null; preview: boolean; date: string }) {
  // No mobile mutation transport exists. This branch can only be a labelled gallery specimen.
  if (!preview || !id) return <ServiceShell title="İşlem doğrulanmadı"><IntegrationNote>Doğrulanmış talep oluşturma sonucu yok. Talep oluşturulduğu kabul edilmedi.</IntegrationNote><ServiceButton label="Taleplerim" secondary onPress={() => router.replace('/taleplerim')} /></ServiceShell>;
  return <ServiceShell title="Sonuç Tasarımı"><View style={{ alignItems: 'center', gap: 18, paddingVertical: 10 }}><View style={{ width: 86, height: 86, borderRadius: 43, backgroundColor: c.green, alignItems: 'center', justifyContent: 'center' }}><Icon name="check" color="white" size={49} /></View><Text style={{ color: c.ink, fontSize: 28, lineHeight: 35, fontWeight: '700', textAlign: 'center' }}>Talebiniz Oluşturuldu!</Text></View><IntegrationNote>SENTETİK BAŞARI TASARIMI · Gerçek talep, rezervasyon veya ödeme oluşturulmadı.</IntegrationNote><ServiceCard><SummaryRow label="Talep no" value="Önizleme örneği — gerçek numara yok" /><SummaryRow label="Hizmet" value={serviceNames[id]} /><SummaryRow label="Maks. fiyat" value="Hesaplanmadı" /><SummaryRow label="Zaman tercihi" value={date ? date + ' · Onaylanmadı' : 'Hemen · Onaylanmadı'} /></ServiceCard><ServiceButton label="Talep Detayına Git" onPress={() => go('request', { category: id, mode: 't122-preview', state: 'searching' })} /><ServiceButton label="Taleplerim" secondary onPress={() => router.replace('/taleplerim')} /></ServiceShell>;
}

function RequestScreen({ request }: { request?: RequestItem }) {
  const data = useCustomer();
  if (!request) return <ServiceShell title="Talep Detayı"><ServiceTitle>Talep bulunamadı</ServiceTitle><ServiceBody>Bu hesaba ait doğrulanmış talep bilgisi bulunmuyor.</ServiceBody><ServiceButton label="Taleplerim" secondary onPress={() => router.replace('/taleplerim')} /></ServiceShell>;
  const id = serviceId(request.category), status = request.state, cancelled = status === 'cancelled', completed = status === 'completed';
  const color = cancelled ? c.red : completed || status === 'assigned' ? c.green : '#1471AF';
  const descriptions = { searching: 'Talebiniz için uygun hizmet veren aranıyor.', assigned: 'Talebinize hizmet veren atandı.', in_progress: 'Hizmetiniz şu anda devam ediyor.', completed: 'Hizmetiniz tamamlandı.', cancelled: 'Talebiniz iptal edildi.', unknown: 'Mevcut durum sunucudan doğrulanamadı.' };
  const steps = ['Talebiniz Alındı', 'Usta Aranıyor', 'Usta Atandı', 'Hizmet Devam Ediyor', 'Hizmet Tamamlandı'];
  const current = { searching: 1, assigned: 2, in_progress: 3, completed: 4, cancelled: -1, unknown: -1 }[status];
  return <ServiceShell title="Talep Detayı"><ServiceCard><View style={{ flexDirection: 'row', alignItems: 'center', gap: 13 }}>{id && <Image source={homePhotos[photoKey[id]]} contentFit="cover" style={{ width: 60, height: 60, borderRadius: 13 }} accessibilityLabel={request.title} />}<View style={{ flex: 1, gap: 5 }}><ServiceTitle>{request.title}</ServiceTitle><Text style={u.small}>{data.preview ? 'Sentetik talep — gerçek kayıt yok' : 'Talep: ' + request.id}</Text></View></View></ServiceCard>
    <View style={{ borderRadius: 15, backgroundColor: color + '16', padding: 15, flexDirection: 'row', gap: 10, alignItems: 'center' }}><Icon name={cancelled ? 'close' : completed ? 'check' : status === 'assigned' ? 'user' : 'clock'} color={color} /><Text style={{ flex: 1, fontWeight: '700', color, fontSize: 18, lineHeight: 25 }}>{statusLabels[status]}</Text></View><ServiceBody center>{descriptions[status]}</ServiceBody>
    {status === 'assigned' && <ServiceCard><ServiceBody>Atanmış hizmet verenin adı, fotoğrafı, puanı ve değerlendirmeleri mevcut mobil veride bulunmuyor.</ServiceBody></ServiceCard>}
    <ServiceCard><ServiceTitle>Hizmet süreci</ServiceTitle>{cancelled ? <><Timeline label="Talebiniz Alındı" active /><Timeline label="İptal Edildi" active color={c.red} /><ServiceBody>İptal nedeni mevcut mobil veride bulunmuyor.</ServiceBody></> : status === 'unknown' ? <ServiceBody>Doğrulanmış süreç bilgisi bekleniyor.</ServiceBody> : steps.map((label, i) => <Timeline key={label} label={label} active={i <= current} current={i === current && !completed} />)}<Text style={u.small}>Aşamalar mevcut durumdan türetilmiştir. Geçmiş olay saatleri henüz sağlanmadı.</Text></ServiceCard>
    {mayShowCancel(request) && <><ServiceButton label="İptal Et" secondary danger onPress={() => go('cancel', { id: request.id })} /><IntegrationNote>İptal kararı ve süresi sunucuda doğrulanmalıdır. Mevcut mobil iptal ekranı işlem göndermez.</IntegrationNote></>}
    {__DEV__ && data.preview && status === 'in_progress' && <ServiceButton label="Ek Maliyet — UI Önizleme" secondary onPress={() => go('extra', { id: request.id })} />}
    {completed && <><ServiceButton label="Hizmeti Değerlendir" secondary icon="star" onPress={() => go('rating', { id: request.id })} /><ServiceButton label="Şikayet" secondary icon="info" onPress={() => go('complaint-new', { id: request.id })} /></>}
    {cancelled && <ServiceButton label="Yeni Talep Oluştur" icon="plus" secondary onPress={() => router.replace('/kategori')} />}
  </ServiceShell>;
}
function Timeline({ label, active, current = false, color = c.green }: { label: string; active: boolean; current?: boolean; color?: string }) { return <View style={{ flexDirection: 'row', gap: 13, minHeight: 45, alignItems: 'center' }}><View style={{ width: 26, height: 26, borderRadius: 13, backgroundColor: active ? current ? c.copper : color : '#E2E7EC', alignItems: 'center', justifyContent: 'center' }}>{active && <Icon name={current ? 'clock' : 'check'} color="white" size={16} />}</View><Text style={[u.label, { flex: 1, color: active ? c.ink : '#7B8895' }]}>{label}</Text></View>; }

function SoonScreen() {
  return <ServiceShell title="Yakında Hizmetinizde"><View style={{ alignItems: 'center', paddingVertical: 17, gap: 12 }}><NativeImage testID="soon-megaphone" source={require('../assets/service-flow-t122/megaphone.png')} resizeMode="contain" accessibilityLabel="Turuncu-beyaz megafon" style={{ width: 224, height: 224 }} /><Text style={{ fontSize: 29, lineHeight: 36, fontWeight: '700', color: c.ink, textAlign: 'center' }}>Yeni Hizmet{`\n`}Çok Yakında!</Text></View><ServiceBody center>Hizmet yelpazemizi genişletiyoruz. Bu kategori de yakında HizmetPey'de!</ServiceBody><ServiceCard><View style={{ flexDirection: 'row', alignItems: 'center', gap: 14 }}><Icon name="mail" color={c.copper} size={30} /><Text style={[u.label, { flex: 1 }]}>Açıldığında haberdar ol:</Text></View></ServiceCard><ServiceButton label="Bildirim Al" icon="bell" disabled /><Text style={u.small}>Bildirim aboneliği henüz hazır değil. Bildirim kaydı oluşturulmaz.</Text><ServiceButton label="Kategorilere Dön" secondary icon="back" onPress={() => router.replace('/kategori')} /></ServiceShell>;
}
