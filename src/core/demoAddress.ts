/** Addresses on example.com/.org/.net (the demo family) never get real email. */
export function isDemoAddress(email: string) {
  return /@example\.(com|org|net)$/i.test(email);
}
