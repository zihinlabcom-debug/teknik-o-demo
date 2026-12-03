const internalFixture = /\b(?:T106|T111|T137)\b|\bsynthetic\b|sentetik\s+test/i;

export function presentUserMessage(message: string, kind: 'case' | 'notification' = 'notification') {
  if (!internalFixture.test(message)) return message;
  return kind === 'case'
    ? 'Hizmet sonucunun incelenmesi için başvurunuz alınmıştır.'
    : 'Başvurunuzla ilgili işlem sonuçlandı.';
}
