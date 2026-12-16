class SignupError extends Error {
  constructor(message, field) { super(message); this.status = 400; this.field = field; }
}
function validateDateOfBirth(value, today = new Date()) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new SignupError('Enter your date of birth.', 'dateOfBirth');
  const date = new Date(`${value}T00:00:00Z`);
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0,10) !== value) throw new SignupError('Enter a valid date of birth.', 'dateOfBirth');
  const day = today.toISOString().slice(0,10);
  let age = Number(day.slice(0,4)) - date.getUTCFullYear();
  if (day.slice(5) < value.slice(5)) age--;
  if (age < 18) throw new SignupError('You must be at least 18 years old to sign up.', 'dateOfBirth');
  if (age > 120) throw new SignupError('Enter a valid date of birth.', 'dateOfBirth');
  return value;
}
function text(value, field, max = 200, required = false) {
  if (typeof value !== 'string' || value.trim().length > max || (required && !value.trim())) throw new SignupError(`Enter a valid ${field}.`, field);
  return value.trim();
}
function phone(value, required = true) {
  if (!required && !value) return '';
  const normalized = text(value, 'phone number', 40).replace(/[\s().-]/g, '');
  if (!/^\+[1-9]\d{7,14}$/.test(normalized)) throw new SignupError('Enter a phone number with country code, such as +919876543210.', 'phoneNumber');
  return normalized;
}
function safeUrl(value) {
  if (!value) return '';
  try { const url = new URL(value); if (!['http:','https:'].includes(url.protocol) || url.username || url.password) throw new Error(); return url.href; }
  catch { throw new SignupError('Enter a valid http or https portfolio URL.', 'portfolioUrl'); }
}
function validateFreelancerProfile(input) {
  const hourlyRate = Number(input.hourlyRate);
  if ((typeof input.hourlyRate !== 'string' && typeof input.hourlyRate !== 'number') || !Number.isFinite(hourlyRate) || hourlyRate <= 0 || hourlyRate > 1000000) throw new SignupError('Hourly rate must be greater than 0 and no more than ₹1,000,000.', 'hourlyRate');
  if (!Array.isArray(input.skills) || input.skills.length < 1 || input.skills.length > 30) throw new SignupError('Choose at least one skill (up to 30).', 'skills');
  const skills = [...new Set(input.skills.map(s => text(typeof s === 'string' ? s : s?.name, 'skill', 80, true)))];
  return { dateOfBirth: validateDateOfBirth(input.dateOfBirth), phoneNumber: phone(input.phoneNumber),
    country: text(input.country, 'country', 100, true), city: text(input.city, 'city', 100, true),
    hourlyRate: Math.round(hourlyRate * 100) / 100, skills,
    portfolioUrl: safeUrl(input.portfolioUrl), portfolioTitle: text(input.portfolioTitle || 'Portfolio', 'portfolio title', 160) };
}
function isFreelancerComplete(user, profile) {
  try { validateFreelancerProfile({dateOfBirth:user?.dateOfBirth,phoneNumber:user?.phone,country:profile?.country,city:profile?.city,hourlyRate:profile?.hourlyRate,skills:profile?.skills}); return profile?.country !== 'Unknown'; }
  catch { return false; }
}
module.exports = { SignupError, validateDateOfBirth, validateFreelancerProfile, isFreelancerComplete, phone, safeUrl, text };
