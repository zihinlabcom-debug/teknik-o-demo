export function authEmail(value: string) {
  const email = value.trim().toLowerCase();
  return email.length <= 254 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) ? email : null;
}
export function authPhone(value: string) {
  const digits = value.replace(/\D/g, '');
  const local = digits.startsWith('90') && digits.length === 12 ? digits.slice(2) : digits.startsWith('0') && digits.length === 11 ? digits.slice(1) : digits;
  return /^5\d{9}$/.test(local) ? `+90${local}` : null;
}
// Match the existing web/server validPassword policy; provider Dashboard policy was not queried.
export function passwordRules(password: string) {
  return [
    { ok: password.length >= 10 && password.length <= 128, label: '10–128 karakter' },
    { ok: /[A-Z]/.test(password), label: 'En az bir büyük harf (A–Z)' },
    { ok: /[a-z]/.test(password), label: 'En az bir küçük harf (a–z)' },
    { ok: /[0-9]/.test(password), label: 'En az bir rakam (0–9)' },
  ];
}
export function loginError(email: string, password: string) {
  if (!authEmail(email)) return 'Geçerli bir e-posta adresi girin.';
  if (!password || password.length > 128) return 'Şifrenizi girin (en fazla 128 karakter).';
  return '';
}
export function newPasswordError(password: string, confirmation: string) {
  if (!passwordRules(password).every(rule => rule.ok)) return 'Şifreniz belirtilen güvenlik kurallarını karşılamalı.';
  if (password !== confirmation) return 'Şifreler eşleşmiyor.';
  return '';
}
export type RegistrationFields = { firstName: string; lastName: string; email: string; phone: string; password: string; confirmation: string };
export function registrationError(fields: RegistrationFields) {
  if (!fields.firstName.trim() || !fields.lastName.trim() || `${fields.firstName.trim()} ${fields.lastName.trim()}`.length > 200) return 'Adınızı ve soyadınızı kontrol edin.';
  if (!authEmail(fields.email)) return 'Geçerli bir e-posta adresi girin.';
  if (!authPhone(fields.phone)) return 'Geçerli bir Türkiye cep telefonu numarası girin (5XX XXX XX XX).';
  return newPasswordError(fields.password, fields.confirmation);
}
export function authOutcome(kind: 'email-sent' | 'password-changed') {
  // No verified native outcome contract currently exists. Route/query parameters are never evidence.
  return kind === 'email-sent'
    ? { confirmed: false, title: 'Gönderim doğrulanmadı', description: 'Şifre yenileme isteğinin doğrulanmış sonucu bulunmuyor. E-posta gönderilmiş kabul edilmedi.' }
    : { confirmed: false, title: 'Şifre değişikliği doğrulanmadı', description: 'Doğrulanmış bir şifre güncelleme sonucu bulunmuyor. Hesabınızın şifresi değiştirilmiş kabul edilmedi.' };
}
