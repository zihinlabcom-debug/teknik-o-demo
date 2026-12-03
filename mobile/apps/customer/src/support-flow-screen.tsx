import {PublicContactLink} from './contact-link';
import {useSupportReceipt} from '../../../packages/ui/src/use-support-receipt';
import React, { useState } from 'react';
import { View, Text, Pressable, StyleSheet } from 'react-native';
import { router, useLocalSearchParams } from 'expo-router';
import { useCustomer } from './context';
import { Body, Button, Card, Field, Heading, Icon, MenuRow, Notice, c, go, s } from './design';
import { RequestBrandPage } from './request-brand-ui';
import { corporateInfo, extraPreview, initialWriteTopic, messageErrors, money, resultPreviewAllowed, writeTopics } from './support-flow-presentation';
import type { FlowScreen } from './model';
import { flowHeroKind } from './t124-hero-presentation';

// Existing result views read their own persisted receipt through Session; no direct transport or financial decisions.
export function SupportFlowScreen({ screen }: { screen: FlowScreen }) {
  const data = useCustomer(), params = useLocalSearchParams<{ id?: string; mode?: string; topic?: string; decision?: string;key?:string|string[] }>();
  const [topic, setTopic] = useState<string>(initialWriteTopic(params.topic)), [message, setMessage] = useState(''), [open, setOpen] = useState(false), [errors, setErrors] = useState<string[]>([]);
  const receipt=useSupportReceipt(params.key,!data.preview&&(screen==='message-received'||screen==='feedback-received'));
  const fixture = extraPreview(__DEV__, data.preview), previewResult = resultPreviewAllowed(__DEV__, data.preview, params.mode),result=previewResult||!!receipt.value;
  const requestBack = () => params.id ? go('request', { id: params.id }) : router.navigate('/taleplerim');
  const shell = (title: string, content: React.ReactNode) => <RequestBrandPage title={screen === 'extra' ? 'Ek Maliyet Talebi' : screen === 'extra-detail' ? 'Ek Maliyet Detayı' : screen === 'extra-result' ? result && params.decision === 'approve' ? 'Ek Maliyet Onay Sonucu' : result && params.decision === 'reject' ? 'Ek Maliyet Ret Sonucu' : 'Ek Maliyet Sonucu' : title} compact heroKind={flowHeroKind(screen, topic, params.decision, result)}>{content}</RequestBrandPage>;
  if (screen === 'support-actions') return shell('Şikâyet ve Öneri İşlemleri', <>
    <Body>Başvurularınızı ve geri bildirimlerinizi buradan takip edebilirsiniz.</Body>
    <MenuRow label="Şikâyetlerim" icon="clipboard" onPress={() => go('complaints')} />
    <MenuRow label="Yeni Şikâyet" icon="plus" onPress={() => go('complaint-new')} />
    <MenuRow label="Öneri / Geri Bildirim" icon="mail" onPress={() => go('write', { topic: 'suggestion' })} />
    <MenuRow label="Şikâyet Detayı" description={data.preview ? 'Örnek görünümü incele' : 'Başvurunuzu listeden seçin'} icon="info" onPress={() => go(data.preview ? 'complaint-detail' : 'complaints')} />
    <Notice>Hizmet şikâyetleri ilgili hizmete bağlı başvuru akışından gönderilir. Genel öneri ve mesajlar Bize Yazın bölümünden mevcut destek kaydı olarak gönderilir; kullanılabilirlik bu ortamın yazma iznine bağlıdır.</Notice>
  </>);
  if (screen === 'contact') return shell('İletişim', <>
    <Heading>İletişim ve Kurumsal Bilgiler</Heading>
    {corporateInfo.map(row=>{const content=<View style={s.row}><View style={s.iconTile}><Icon name={row.icon} color={c.copperText}/></View><View style={s.flex}><Text style={s.menuLabel}>{row.label}</Text><Text style={s.body}>{row.value}</Text></View></View>;return <Card key={row.label}>{row.label==='Telefon'||row.label==='E-posta'?<PublicContactLink channel={row.label==='Telefon'?'phone':'email'} enabled={!data.preview&&data.state==='ready'}>{content}</PublicContactLink>:content}</Card>})}
    <Button label="Bize Yazın" icon="send" onPress={() => go('write')} />
  </>);
  if (screen === 'write') return shell('Bize Yazın', <>
    <CenterIcon name="mail" /><Heading>Bize Yazın</Heading><Body center>Öneri, şikâyet veya iş başvurunuz için bize mesaj gönderin.</Body>
    <Text style={s.fieldLabel}>Konu Başlığı</Text>
    <View style={l.select}><Pressable testID="write-topic-toggle" accessibilityRole="button" accessibilityLabel="Konu Başlığı Seçimi" accessibilityState={{ expanded: open }} onPress={() => setOpen(!open)} style={l.selectToggle}><Text style={[s.body, s.flex]}>{topic || 'Konu seçin'}</Text><Icon name={open ? 'close' : 'arrow'} color={c.copperText} size={20} /></Pressable>
      {open ? <View testID="write-topic-options" accessibilityRole="radiogroup">{writeTopics.map((value, i) => <Pressable key={value} accessibilityRole="radio" accessibilityLabel={value} accessibilityState={{ checked: topic === value }} onPress={() => { setTopic(value); setOpen(false); setErrors([]); }} style={[l.topic, topic === value && { backgroundColor: c.pale }]}><Icon name={['mail','info','clipboard'][i]} color={c.copperText} /><Text style={[s.body, s.flex]}>{value}</Text></Pressable>)}</View> : null}
    </View>
    <Field label="Mesajınız" multiline maxLength={500} value={message} onChangeText={setMessage} placeholder="Mesajınızı detaylı olarak yazınız…" />
    <Text testID="write-character-count" style={l.counter}>{message.length} / 500</Text>
    {errors.map(error => <Text key={error} accessibilityRole="alert" style={l.error}>{error}</Text>)}
    <Notice>Bu form genel iletişim ve geri bildirim amaçlıdır. Hizmet şikâyetleri için Şikâyetlerim, hizmet garantisi için Garanti İşlemleri bölümünü kullanabilirsiniz.</Notice>
    <Button label="Gönder" icon="send" disabled />
    <Body>Gerçek mesaj gönderimi henüz kullanılamıyor.</Body>
    {__DEV__ && data.preview ? <Button label="Örnek Sonucu İncele" tone="outline" onPress={() => { const next = messageErrors(topic, message); setErrors(next); if (!next.length) go('message-received', { mode: 't124-preview' }); }} /> : null}
  </>);
  if (screen === 'message-received' || screen === 'feedback-received') return shell('İletişim', <>
    <CenterIcon name={result ? 'check' : 'info'} success={result} />
    <Heading>{receipt.value?(receipt.value.topic==='suggestion'?'Geri Bildiriminiz Kaydedildi':'Mesajınız Kaydedildi'):previewResult?'Mesajınız Alındı':'Gönderim doğrulanmadı'}</Heading>
    <Notice warning>{receipt.value?'Mesaj kaydı oluşturuldu ve hesabınızda görüntülenebiliyor.':previewResult?'Örnek görünüm · Gerçek mesaj gönderilmedi':'Gönderim sonucu belirlenemedi. Mesajınız gönderilmiş kabul edilmez.'}</Notice>
    <Body center>{receipt.value?(receipt.value.status==='queued'?'Destek ekibine iletilmek üzere kaydedildi. Yanıt henüz yok.':receipt.value.status==='triaged'?'Mesajınız inceleniyor.':'Mesaj kaydı kapalı.'):previewResult?'Bu ekran sonuç tasarımının önizlemesidir. Mesaj kaydı oluşturulmadı.':receipt.loading?'Mesaj durumu kontrol ediliyor.':'Yeni bir mesaj hazırlayabilir veya Destek ekranına dönebilirsiniz.'}</Body>
    {receipt.error?<Text accessibilityRole="alert" style={l.error}>{receipt.error}</Text>:null}
    {receipt.value?<Card><Text style={s.menuLabel}>Mesajınız</Text><Body>{receipt.value.message}</Body></Card>:null}
    {receipt.canRefresh?<Button label="Mesaj Durumunu Yenile" tone="outline" onPress={receipt.refresh}/>:null}
    <Button label="Tamam" onPress={() => router.navigate('/destek')} />
  </>);
  const warning = <Notice warning>{fixture ? 'UI Önizlemesi · Örnek tutarlar · Gerçek Finansal Karar Yok' : 'Doğrulanmış ek maliyet teklifi ve işlem yetkisi bulunmuyor. Onay veya ret gönderilemez.'}</Notice>;
  if (screen === 'extra') return shell('Ek Maliyet', <>
    <CenterIcon name="clipboard" /><Heading>Ek Maliyet Talebi</Heading><Body center>Hizmet veren, planlanan hizmet sırasında ortaya çıkan ek bir işlem için sizden onay talep ediyor.</Body>
    {warning}<Card><InfoRow icon="tool" label="Hizmet" value={fixture?.service ?? 'Doğrulanmadı'} /><InfoRow icon="calendar" label="Talep No" value={fixture?.reference ?? 'Doğrulanmadı'} /><InfoRow icon="user" label="Hizmet Veren" value={fixture?.provider ?? 'Doğrulanmadı'} /></Card>
    <Notice>Ek maliyet yalnızca öngörülemeyen durumlar veya sizin onayınızla yapılacak ek işlemler için talep edilir.</Notice>
    <Button label="Ek Maliyet Detayını Gör" onPress={() => go('extra-detail', params.id ? { id: params.id } : {})} />
  </>);
  if (screen === 'extra-detail') return shell('Ek Maliyet', <>
    <CenterIcon name="card" /><Heading>Ek Maliyet Detayı</Heading>{warning}
    <Card tint><Heading>Ek Maliyet Gerekçesi</Heading><Body>{fixture?.reason ?? 'Sunucudan doğrulanmış gerekçe bekleniyor.'}</Body></Card>
    <View style={l.rows}><InfoRow icon="tool" label="Ek İşlem" value={fixture?.operation ?? 'Doğrulanmadı'} /><InfoRow icon="card" label="Mevcut Tutar" value={money(fixture?.current)} /><InfoRow icon="plus" label="Ek Maliyet Tutarı" value={money(fixture?.additional)} copper /></View>
    <Card tint><Text style={s.menuLabel}>Güncel Toplam Tutar</Text><Text style={l.total}>{money(fixture?.total)}</Text><Body center>{fixture ? '(Önceki: 1.750 TL) + (Ek: 1.250 TL) · Örnek' : 'Sunucu doğrulaması bekleniyor'}</Body></Card>
    <View testID="extra-preview-decisions" style={l.decisions}>{(['approve','reject'] as const).map(decision => <Pressable key={decision} accessibilityRole="button" accessibilityLabel={decision === 'approve' ? 'Onaylıyorum — Yalnız Önizleme' : 'Onaylamıyorum — Yalnız Önizleme'} accessibilityState={{ disabled: !fixture }} disabled={!fixture} onPress={() => go('extra-result', { mode: 't124-preview', decision, ...(params.id ? { id: params.id } : {}) })} style={[l.decision, { backgroundColor: decision === 'approve' ? '#14802B' : '#FFF0F0', borderColor: decision === 'approve' ? '#14802B' : c.red, opacity: fixture ? 1 : .45 }]}><Icon name={decision === 'approve' ? 'check' : 'close'} size={34} color={decision === 'approve' ? 'white' : c.red} /><Text style={[l.decisionTitle, { color: decision === 'approve' ? 'white' : c.red }]}>{decision === 'approve' ? 'Onaylıyorum' : 'Onaylamıyorum'}</Text><Text style={[l.decisionBody, { color: decision === 'approve' ? 'white' : c.red }]}>{decision === 'approve' ? 'Hizmete Devam Edilsin' : 'Hizmete Mevcut Kapsamda Devam Edilsin'}</Text><Text style={[l.decisionBody, { color: decision === 'approve' ? 'white' : c.red }]}>Yalnız önizleme</Text></Pressable>)}</View>
  </>);
  const validDecision = result && !!fixture && (params.decision === 'approve' || params.decision === 'reject');
  return shell('Ek Maliyet', <><CenterIcon name={validDecision ? 'check' : 'info'} success={validDecision} /><Heading>{validDecision ? 'Kararınız Alındı' : 'Karar doğrulanmadı'}</Heading><Notice warning>{validDecision ? 'Örnek Sonuç / Gerçek Finansal İşlem Yapılmadı' : 'Doğrulanmış işlem sonucu olmadan başarılı finansal karar gösterilmez.'}</Notice>
    <Body center>{validDecision ? `Bu ekran ${params.decision === 'approve' ? 'onay' : 'ret'} sonucunun yalnız görsel örneğidir. Karar sunucuya gönderilmedi.` : 'Talebin mevcut kapsamı ve tutarı değiştirilmedi.'}</Body>
    <Card><InfoRow icon="card" label={params.decision === 'reject' ? 'Reddedilen Ek Maliyet · Örnek' : 'Onaylanan Ek Maliyet · Örnek'} value={money(validDecision ? fixture?.additional : null)} /><InfoRow icon="card" label="Güncel Toplam Tutar · Örnek" value={money(validDecision ? params.decision === 'approve' ? fixture?.total : fixture?.current : null)} /></Card><Button label="Talep Detayına Dön" onPress={requestBack} /></>);
}
function CenterIcon({ name, success = false }: { name: string; success?: boolean }) { return <View style={[l.centerIcon, success && { backgroundColor: '#E6F5E6' }]}><Icon name={name} size={54} color={success ? c.green : c.copper} /></View>; }
function InfoRow({ icon, label, value, copper = false }: { icon: string; label: string; value: string; copper?: boolean }) { return <View style={l.infoRow}><Icon name={icon} color={c.copper} size={25} /><View style={s.flex}><Text style={s.caption}>{label}</Text><Text style={[s.menuLabel, copper && { color: c.copperText }]}>{value}</Text></View></View>; }
const l = StyleSheet.create({ centerIcon: { alignSelf: 'center', width: 92, height: 92, borderRadius: 46, backgroundColor: c.pale, alignItems: 'center', justifyContent: 'center' }, select: { borderWidth: 1, borderColor: c.copper, borderRadius: 15, overflow: 'hidden', backgroundColor: 'white' }, selectToggle: { flexDirection: 'row', alignItems: 'center', minHeight: 52, paddingHorizontal: 14, gap: 10 }, topic: { minHeight: 50, padding: 12, gap: 12, flexDirection: 'row', alignItems: 'center' }, counter: { textAlign: 'right', fontSize: 12, color: c.muted }, error: { color: c.red, fontSize: 14, lineHeight: 20 }, infoRow: { flexDirection: 'row', alignItems: 'center', gap: 13, paddingVertical: 10, borderBottomWidth: StyleSheet.hairlineWidth, borderColor: c.line }, rows: { paddingHorizontal: 6 }, total: { textAlign: 'center', fontSize: 29, fontWeight: '800', color: c.ink }, decisions: { flexDirection: 'row', gap: 10 }, decision: { flex: 1, borderWidth: 1, borderRadius: 18, padding: 12, alignItems: 'center', gap: 7 }, decisionTitle: { fontSize: 18, fontWeight: '800', textAlign: 'center' }, decisionBody: { fontSize: 13, lineHeight: 18, textAlign: 'center' } });
