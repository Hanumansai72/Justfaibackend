function redact(value) {
  const data = JSON.parse(JSON.stringify(value));
  const walk = (node) => {
    if (!node || typeof node !== "object") return node;
    if (Array.isArray(node)) return node.map(walk);
    for (const key of Object.keys(node)) {
      if (
        [
          "password",
          "passwordHash",
          "googleId",
          "publicId",
          "requestHash",
          "creationRequestHash",
          "lease",
        ].includes(key)
      ) {
        delete node[key];
        continue;
      }
      if (key === "details" && typeof node[key] === "string")
        node[key] = node[key].replace(
          /Bearer\s+\S+|(?:password|token|secret|apiKey)\s*[:=]\s*\S+|mongodb(?:\+srv)?:\/\/\S+/gi,
          "[redacted]",
        );
      else node[key] = walk(node[key]);
    }
    return node;
  };
  return walk(data);
}
module.exports = { redact };
