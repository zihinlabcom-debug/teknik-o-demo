import React, { useCallback, type ReactNode } from 'react';
import { KeyboardAvoidingView, Platform, Pressable, ScrollView, StatusBar, StyleSheet, Text, TextInput, View, useWindowDimensions, type TextInputProps } from 'react-native';
import { Image } from 'expo-image';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { router, useFocusEffect } from 'expo-router';
import { homeBrandSymbol, homeBrandWordmark } from './assets';
import { Icon, c } from './design';
import { useCustomer } from './context';
import { CompactHero } from './compact-hero';
import { serviceHeroPhoto } from './compact-hero-presentation';

export function ServiceHero({ title, back }: { title: string; back?: () => void }) {
  const { preview } = useCustomer();
  return <View testID="service-hero"><CompactHero title={title} photo={serviceHeroPhoto(title)} artSource={title === 'Yakında Hizmetinizde' ? require('../assets/service-flow-t122/megaphone.png') : undefined} showIllustration={title === 'Talep Detayı'} onBack={back ?? (() => router.canGoBack() ? router.back() : router.replace('/kategori'))} notice={preview ? <Text style={u.ribbon}>TASARIM ÖNİZLEMESİ · GERÇEK İŞLEM YOK</Text> : null} /></View>;
}
export function ServiceShell({ title, children, back, illustration, scrollRef }: { title: string; children: ReactNode; back?: () => void; illustration?: ReactNode; scrollRef?: React.RefObject<React.ComponentRef<typeof ScrollView> | null> }) {
  const insets = useSafeAreaInsets();
  return <KeyboardAvoidingView testID="service-shell" style={u.screen} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
    <ScrollView ref={scrollRef} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag" contentContainerStyle={{ paddingBottom: insets.bottom + 24 }}>
      <ServiceHero title={title} back={back} />
      {illustration}
      <View style={u.content}>{children}</View>
    </ScrollView>
  </KeyboardAvoidingView>;
}
export function ServiceButton({ label, onPress, disabled = false, secondary = false, icon = 'arrow', danger = false }: { label: string; onPress?: () => void; disabled?: boolean; secondary?: boolean; icon?: string; danger?: boolean }) {
  return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ disabled }} disabled={disabled} onPress={onPress} style={({ pressed }) => [u.button, secondary ? u.secondary : { backgroundColor: danger ? c.red : c.copper }, disabled && { opacity: .5 }, pressed && { opacity: .8 }]}><Text style={[u.buttonText, secondary && { color: c.ink }]}>{label}</Text><Icon name={icon} color={secondary ? c.ink : 'white'} size={21} /></Pressable>;
}
export function ServiceCard({ children, tint = false }: { children: ReactNode; tint?: boolean }) { return <View style={[u.card, tint && { backgroundColor: '#FFF2E6', borderColor: '#F1D6BE' }]}>{children}</View>; }
export function ServiceTitle({ children }: { children: ReactNode }) { return <Text accessibilityRole="header" style={u.title}>{children}</Text>; }
export function ServiceBody({ children, center = false }: { children: ReactNode; center?: boolean }) { return <Text style={[u.body, center && { textAlign: 'center' }]}>{children}</Text>; }
export function IntegrationNote({ children }: { children: ReactNode }) { return <View style={u.note}><Icon name="info" size={18} color="#976038" /><Text style={u.noteText}>{children}</Text></View>; }
export function ServiceField({ label, ...props }: TextInputProps & { label: string }) { return <View style={{ gap: 7 }}><Text style={u.label}>{label}</Text><TextInput accessibilityLabel={label} placeholderTextColor="#85929D" style={u.input} {...props} /></View>; }
export function ServiceChoice({ label, detail, selected, disabled, onPress, icon = 'check' }: { label: string; detail?: string; selected?: boolean; disabled?: boolean; onPress?: () => void; icon?: string }) { return <Pressable accessibilityRole="button" accessibilityLabel={label} accessibilityState={{ selected: !!selected, disabled: !!disabled }} disabled={disabled} onPress={onPress} style={[u.choice, selected && { borderColor: c.copper, backgroundColor: '#FFF1E5' }, disabled && { opacity: .5 }]}><View style={u.choiceIcon}><Icon name={icon} color={c.copperText} size={21} /></View><View style={{ flex: 1, gap: 4 }}><Text style={u.choiceLabel}>{label}</Text>{detail && <Text style={u.small}>{detail}</Text>}</View><Icon name={selected ? 'check' : 'arrow'} color={c.copper} size={18} /></Pressable>; }
export const u = StyleSheet.create({
  screen: { flex: 1, backgroundColor: c.canvas }, brandRow: { paddingHorizontal: 10, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-start', gap: 5 }, back: { width: 44, height: 48, alignItems: 'center', justifyContent: 'center' }, headerTitle: { fontSize: 23, lineHeight: 29, fontWeight: '700', color: 'white', marginHorizontal: 22, marginTop: 9 }, ribbon: { color: '#F3C9A8', fontSize: 8, lineHeight: 13, marginHorizontal: 22, marginTop: 9, marginBottom: 5 },
  content: { padding: 18, gap: 16 }, title: { fontSize: 21, lineHeight: 27, fontWeight: '700', color: c.ink }, body: { fontSize: 14, lineHeight: 21, color: c.muted }, small: { fontSize: 12, lineHeight: 18, color: c.muted }, label: { fontSize: 14, lineHeight: 20, color: c.ink, fontWeight: '600' }, card: { padding: 17, gap: 14, borderRadius: 22, backgroundColor: 'white', borderWidth: 1, borderColor: '#E6EBEF' },
  button: { minHeight: 52, paddingVertical: 13, paddingHorizontal: 18, borderRadius: 16, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 10 }, buttonText: { flexShrink: 1, fontSize: 16, lineHeight: 23, fontWeight: '700', color: 'white', textAlign: 'center' }, secondary: { borderWidth: 1, borderColor: '#A9B7C5', backgroundColor: 'white' }, note: { padding: 13, backgroundColor: '#FFF1E6', borderRadius: 14, flexDirection: 'row', alignItems: 'flex-start', gap: 9 }, noteText: { flex: 1, color: '#845735', fontSize: 12, lineHeight: 18 },
  input: { minHeight: 48, borderRadius: 13, borderWidth: 1, borderColor: '#DAE2E8', backgroundColor: '#FCFDFE', paddingHorizontal: 14, paddingVertical: 12, fontSize: 16, color: c.ink }, choice: { minHeight: 68, flexDirection: 'row', alignItems: 'center', gap: 10, padding: 13, borderWidth: 1, borderColor: '#E0E7ED', borderRadius: 16, backgroundColor: 'white' }, choiceIcon: { width: 38, height: 38, borderRadius: 12, backgroundColor: '#FFF0E4', alignItems: 'center', justifyContent: 'center' }, choiceLabel: { fontSize: 15, lineHeight: 21, fontWeight: '700', color: c.ink }, chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 }, chip: { paddingHorizontal: 12, paddingVertical: 10, minHeight: 44, borderWidth: 1, borderColor: '#DCE3E9', borderRadius: 12, justifyContent: 'center', backgroundColor: 'white', maxWidth: '100%' }, chipSelected: { borderColor: c.copper, backgroundColor: '#FFF0E3' }, summaryRow: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: 14 }, heroPhoto: { width: '100%', height: 145 },
});
