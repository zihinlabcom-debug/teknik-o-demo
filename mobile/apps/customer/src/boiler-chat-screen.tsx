import {useSession} from '@hizmetpey/ui';
import {parseAssessment,type AssessmentReply} from '@hizmetpey/contracts';
import React, { useEffect, useRef, useState } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useCustomer } from './context';
import { c, Icon } from './design';
import { ServiceHero } from './service-flow-ui';

// Web: use-service-conversation.ts and teshis/page.tsx. This is only the offline
// presentation of that transcript/composer layout; no second diagnosis engine.
export function BoilerChatScreen({ onPrice }: { onPrice: () => void }) {
  const { preview,accountId } = useCustomer(), insets = useSafeAreaInsets();
  const [input, setInput] = useState(''), [drafts, setDrafts] = useState<{ id: number; text: string }[]>([]);
  const history = useRef<React.ComponentRef<typeof ScrollView>>(null), sequence = useRef(0), followLatest = useRef(true), scrollToDraft = useRef(false);
  function addDraft() {
    const text = input.trim();
    if (!preview || !text || text.length > 6000) return;
    // Intentionally no submit(endpoint), server tokens, assistant reply or fake loading.
    followLatest.current = true;
    scrollToDraft.current = true;
    const draft = { id: ++sequence.current, text };
    setDrafts(current => [...current, draft]); setInput('');
  }
  if(!preview)return <ConnectedBoilerChat key={accountId??'anonymous'} onPrice={onPrice}/>;
  return <KeyboardAvoidingView testID="boiler-chat-screen" style={s.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ServiceHero title="Kombi AI Sohbeti" />
    <View style={s.connection} accessibilityRole="alert"><Icon name="info" color={c.copperText} size={16} /><Text style={s.connectionText}>{preview ? 'Önizleme · AI bağlı değil · Mesajlar gönderilmez' : 'Mobil AI bağlantısı henüz hazır değil. Mesaj gönderilemez.'}</Text></View>
    <ScrollView ref={history} testID="boiler-chat-history" style={s.history} contentContainerStyle={s.transcript} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" scrollEventThrottle={80}
      onScroll={event => { const { contentOffset, contentSize, layoutMeasurement } = event.nativeEvent; followLatest.current = contentSize.height - contentOffset.y - layoutMeasurement.height <= 96; }}
      onLayout={() => { if (followLatest.current) history.current?.scrollToEnd({ animated: false }); }}
      onContentSizeChange={() => { if (scrollToDraft.current || followLatest.current) { scrollToDraft.current = false; history.current?.scrollToEnd({ animated: false }); } }}>
      <View style={s.guideRow}><View style={s.guideAvatar}><Icon name="spark" size={18} color={c.copperText} /></View><View style={s.guideBubble}><Text style={s.guideLabel}>Sohbet rehberi · AI yanıtı değil</Text><Text style={s.message}>Kombinizdeki sorunu yazın. Biliyorsanız marka, model ve ekrandaki arıza kodunu aynı mesajda paylaşabilirsiniz.</Text></View></View>
      {drafts.map(draft => <View key={draft.id} testID="boiler-user-draft" style={s.userBubble}><Text style={[s.message, { color: 'white' }]}>{draft.text}</Text><Text style={s.draftStatus}>Yerel taslak · Gönderilmedi</Text></View>)}
      {drafts.length > 0 && <View testID="boiler-no-response" style={s.noResponse}><Icon name="lock" size={16} color={c.muted} /><Text style={s.help}>AI yanıtı alınmadı. Webdeki soru ve seçenekler ancak güvenli sunucu bağlantısı kurulduğunda gösterilebilir.</Text></View>}
    </ScrollView>
    <View testID="boiler-chat-composer" style={[s.composer, { paddingBottom: Math.max(insets.bottom, 12) }]}>
      <View style={s.inputRow}><TextInput testID="boiler-chat-input" accessibilityLabel="Kombi sohbet mesajı" value={input} onChangeText={setInput} editable={preview} multiline maxLength={6000} placeholder="Arızayı, varsa kodu ve belirtileri yazın…" placeholderTextColor="#758594" style={s.input} />
        <Pressable accessibilityRole="button" accessibilityLabel="Mesajı yerel taslak olarak ekle" accessibilityHint="Gerçek AI servisine gönderilmez" accessibilityState={{ disabled: !preview || !input.trim() }} disabled={!preview || !input.trim()} onPress={addDraft} style={[s.send, (!preview || !input.trim()) && { opacity: .4 }]}><Icon name="send" color="white" size={22} /></Pressable>
      </View><View style={s.footer}><Text style={s.footerNote}>Teşhis veya fiyat üretilmez.</Text>{preview && <Pressable accessibilityRole="button" accessibilityLabel="Fiyat Tasarımını İncele" onPress={onPrice} style={s.inspect}><Text style={s.inspectText}>Fiyat tasarımını incele</Text><Icon name="arrow" color={c.copperText} size={14} /></Pressable>}</View>
    </View>
  </KeyboardAvoidingView>;
}

function ConnectedBoilerChat({onPrice}:{onPrice:()=>void}){
 const customer=useCustomer();
 const session=useSession(),insets=useSafeAreaInsets(),owner=session.account?.id;
 const [input,setInput]=useState(''),[messages,setMessages]=useState<{role:'user'|'assistant';content:string}[]>([]),[reply,setReply]=useState<AssessmentReply|null>(null),[busy,setBusy]=useState(false),[error,setError]=useState('');
 const controller=useRef<AbortController|null>(null),pending=useRef(false),sequence=useRef(0),active=useRef(true);
 useEffect(()=>{active.current=true;return()=>{active.current=false;controller.current?.abort()}},[]);
 async function send(text=input){
  const message=text.trim();if(!owner||!message||message.length>6000||pending.current)return;
  pending.current=true;setBusy(true);setError('');const abort=new AbortController();controller.current=abort;
  try{const raw=await session.assessBoiler({message,history:messages.slice(-8),conversationToken:reply?.conversationToken??null,turnId:'mobile-'+Date.now().toString(36)+'-'+(++sequence.current).toString(36)},abort.signal);const next=parseAssessment(raw);if(active.current&&!abort.signal.aborted){setReply(next);customer.saveServiceAssessment(next);setMessages(rows=>[...rows.slice(-30),{role:'user',content:message},{role:'assistant',content:next.message}]);setInput('')}}
  catch{if(active.current&&!abort.signal.aborted)setError('Değerlendirme alınamadı veya bağlantı henüz etkin değil. Yanıt ve fiyat üretilmedi. Mesajınızı kontrol edip yeniden gönderebilirsiniz.');}
  finally{pending.current=false;if(active.current&&!abort.signal.aborted)setBusy(false);}
 }
 return <KeyboardAvoidingView style={s.screen} behavior={Platform.OS==='ios'?'padding':undefined}><ServiceHero title="Kombi AI Sohbeti"/><ScrollView style={s.history} contentContainerStyle={s.transcript} keyboardShouldPersistTaps="handled"><View style={s.guideBubble}><Text style={s.message}>Kombinizdeki sorunu, biliyorsanız marka, model ve arıza kodunu yazın.</Text></View>{messages.map((row,index)=><View key={`${row.role}:${index}`} style={row.role==='user'?s.userBubble:s.guideBubble}><Text style={[s.message,row.role==='user'&&{color:'white'}]}>{row.content}</Text></View>)}{reply?.options.map((option,index)=><Pressable key={`${index}:${option}`} accessibilityRole="button" disabled={busy} accessibilityState={{disabled:busy}} style={s.guideBubble} onPress={()=>void send(option)}><Text style={s.message}>{option}</Text></Pressable>)}{reply?.price?<View style={s.guideBubble}><Text style={s.guideLabel}>{reply.price.title}</Text><Text style={s.message}>{reply.price.amount??'Kesin tutar sağlanmadı'}</Text>{reply.price.lines.map((line,index)=><Text key={`${index}:${line.label}`} style={s.message}>{line.label}: {line.value}</Text>)}{reply.acceptedMaximum?<Pressable accessibilityRole="button" style={s.inspect} onPress={onPrice}><Text style={s.inspectText}>Fiyatı İncele ve Talep Oluştur</Text></Pressable>:null}</View>:null}{error?<Text accessibilityRole="alert" style={s.connectionText}>{error}</Text>:null}{busy?<Text accessibilityRole="progressbar" style={s.help}>Değerlendirme hazırlanıyor…</Text>:null}</ScrollView><View style={[s.composer,{paddingBottom:Math.max(insets.bottom,12)}]}><View style={s.inputRow}><TextInput accessibilityLabel="Kombi sohbet mesajı" style={s.input} value={input} onChangeText={setInput} maxLength={6000} multiline editable={!busy&&!!owner} placeholder="Arızayı ve belirtileri yazın…"/><Pressable accessibilityRole="button" accessibilityLabel="Mesajı gönder" disabled={!owner||busy||!input.trim()} accessibilityState={{disabled:!owner||busy||!input.trim()}} onPress={()=>void send()} style={[s.send,(busy||!input.trim())&&{opacity:.4}]}><Icon name="send" color="white" size={22}/></Pressable></View></View></KeyboardAvoidingView>;
}

const s = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.canvas }, connection: { flexDirection: 'row', gap: 7, paddingHorizontal: 17, paddingVertical: 11, alignItems: 'center', backgroundColor: '#FFF3E8' }, connectionText: { flex: 1, fontSize: 11, lineHeight: 16, color: '#895A37' }, history: { flex: 1 }, transcript: { padding: 17, paddingBottom: 24, gap: 16, flexGrow: 1 },
  guideRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 9 }, guideAvatar: { width: 28, height: 28, borderRadius: 14, backgroundColor: '#FFE8D4', justifyContent: 'center', alignItems: 'center' }, guideBubble: { flex: 1, padding: 15, borderRadius: 18, borderTopLeftRadius: 4, backgroundColor: 'white', borderWidth: 1, borderColor: '#E1E7EC', gap: 9 }, guideLabel: { fontSize: 11, lineHeight: 16, fontWeight: '600', color: c.copperText }, message: { fontSize: 15, lineHeight: 23, color: c.ink }, userBubble: { marginLeft: 37, backgroundColor: c.navy, borderRadius: 18, borderTopRightRadius: 4, padding: 15, gap: 8 }, draftStatus: { fontSize: 10, lineHeight: 15, color: '#CEDCE8' }, noResponse: { flexDirection: 'row', gap: 9, alignItems: 'flex-start', paddingHorizontal: 5 }, help: { flex: 1, fontSize: 12, lineHeight: 18, color: c.muted },
  composer: { paddingTop: 12, paddingHorizontal: 14, borderTopWidth: 1, borderColor: '#DDE5EC', backgroundColor: 'white', gap: 7 }, inputRow: { flexDirection: 'row', alignItems: 'flex-end', gap: 8 }, input: { flex: 1, minHeight: 48, maxHeight: 112, borderRadius: 16, backgroundColor: '#F0F4F7', paddingHorizontal: 14, paddingVertical: 13, fontSize: 16, lineHeight: 22, color: c.ink, textAlignVertical: 'top' }, send: { width: 48, height: 48, borderRadius: 16, backgroundColor: c.copper, justifyContent: 'center', alignItems: 'center' }, footer: { flexDirection: 'row', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 4 }, footerNote: { fontSize: 10, lineHeight: 16, color: c.muted }, inspect: { minHeight: 32, flexDirection: 'row', alignItems: 'center', gap: 3 }, inspectText: { fontSize: 10, lineHeight: 16, fontWeight: '600', color: c.copperText },
});
