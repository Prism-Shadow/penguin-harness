// What must not stay in something the Agent keeps from a task of the user's. A script knows contact
// data, keys and paths by their form; names it does not.
const FORMS = [
  /[\w.+-]+@(?!example\.|\S*\.example\b)[a-z0-9-]+(?:\.[a-z0-9-]+)*\.[a-z]{2,}/gi,
  /(?<![\d.])(?:\+?86[- ]?)?1[3-9]\d[- ]?\d{4}[- ]?\d{4}(?![\d.])/g,
  /(?<![\d.])(?:\+\d{1,3}[- ])?\(?[2-9]\d{2}\)?[- ](?!555-01)\d{3}-\d{4}(?![\d.])/g,
  /\b(?:sk|pk|rk|ghp|gho|ghs|xox[abprs]|AKIA|AIza)[-_]?[\w-]{16,}/g,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/g,
  /\/(?:home|Users)\/(?!user\b|you\b|name\b)[^\s/"'`<>:]+[^\s"'`<>:]*/g,
];
export const withoutPrivate = (text) =>
  FORMS.reduce((clean, form) => clean.replace(form, "[removed]"), text);
