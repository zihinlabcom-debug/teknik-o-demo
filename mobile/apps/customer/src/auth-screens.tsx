import React from 'react';
import { View } from 'react-native';
import { router } from 'expo-router';
import { useCustomer } from './context';
import { Body, Blocked, Button, Field, Heading, Icon, Notice, Page, c } from './design';
import type { FlowScreen } from './model';
import { CustomerAuthFlow } from './customer-auth-screens';
import { RequestBrandPage } from './request-brand-ui';

export { WelcomeScreen, OnboardingScreen } from './onboarding-screen';
export { CustomerLoginScreen as LoginScreen } from './customer-auth-screens';
export function AuthFlow({ screen }: { screen: FlowScreen }) {
  return ['register', 'verify', 'account-created', 'recover', 'email-sent', 'new-password', 'password-changed'].includes(screen) ? <CustomerAuthFlow screen={screen} /> : <LegacyAuthFlow screen={screen} />;
}
function LegacyAuthFlow({ screen }: { screen: FlowScreen }) {
  const data = useCustomer();
  const title = screen === 'address' ? 'Adres Bilgileri' : screen === 'account-created' ? 'Hesap Oluşturuldu' : 'Hesap Erişimi';
  return <RequestBrandPage title={title} compact>
    {screen === 'account-created' ? <><View style={{ alignItems: 'center', padding: 20 }}><Icon name="check" color={c.copperText} size={64} /></View><Heading>{data.preview ? title : 'İşlem sonucu doğrulanmadı'}</Heading><Body>{data.preview ? 'Bu, sonuç ekranının yerel tasarım önizlemesidir. Hesap oluşturulmadı, e-posta gönderilmedi ve şifre değiştirilmedi.' : 'Doğrulanmış sunucu yanıtı olmadan bu işlem başarılı gösterilemez.'}</Body><Button label="Giriş Yap’a Dön" tone="outline" onPress={() => router.replace('/login')} /></> : screen === 'address' ? <><AddressFields /><Blocked /><Button label="Adresi Kaydet" disabled /></> : null}
  </RequestBrandPage>;
}
export function AddressFields() {
  return <><Field label="İl" placeholder="Doğrulanmış il kataloğu bekleniyor" editable={false} /><Field label="İlçe" placeholder="Önce il seçilmeli" editable={false} /><Field label="Mahalle" placeholder="Adres satırında belirtin" /><Field label="Açık adres" multiline placeholder="Mahalle, sokak, bina ve daire bilgileri" /><Notice>Web modeli: cityId → districtId → addressLine. Mahalle ayrı katalog olarak doğrulanmadığından adres satırında yer alır; sahte il/ilçe listesi kullanılmaz.</Notice></>;
}
