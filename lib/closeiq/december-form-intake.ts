// Each intake hold covers one publisher edition. Keep every observed source
// digest with that edition so a clearance can be applied independently.
const heldEditions = [
  {
    edition: "FloridaBar-ASIS-8", label: /\b(?:florida\s*bar|far\s*bar|fr\s*bar)\s*as\s*is\s*8\b/,
    sourceDigests: [
      "7e450011507343983b1b4353c8b5d0076684e5255d6c64921d3e08674ac1eaaa",
    ],
  },
  {
    edition: "FloridaBar-8", label: /\b(?:florida\s*bar|far\s*bar|fr\s*bar)\s*8\b/,
    sourceDigests: [
      "ea433e45c35baaf267704d0d15ebb71fd56223b661bbf15bb8fce1680ac8ef8a",
      "1f0279877889c79b617643f8f46f52fdc0e0fc05b50b338f4c5b8d783d1d4ba3",
    ],
  },
  {
    edition: "RCD-9", label: /\brcd\s*9\b/,
    sourceDigests: [
      "3d097327ab242a6b66ee4dd1faa785b3cda120f9cc49b6154a3cfde5f4d4f2aa",
    ],
  },
  {
    edition: "SPDR-5", label: /\bspdr\s*5\b/,
    sourceDigests: [
      "1f6a0c11d3847671bc102437d2a887b4a6ae1f0ed90317a225879338637ddf29",
    ],
  },
  {
    edition: "CAOT-3", label: /\bcaot\s*3\b/,
    sourceDigests: [
      "06b7cc06bb4936d2db6fbece5c11914266a531b116bce5b8801d840a6c5d5d56",
    ],
  },
  {
    edition: "CRSP17x", label: /\bcrsp\s*17x\b/,
    sourceDigests: [
      "a68c5429316e6c68141816374ec1ad8cb4db647d28b4b8afeb512208cc461d3c",
    ],
  },
  {
    edition: "VAC-16", label: /\bvac\s*16\b/,
    sourceDigests: [
      "19fe5bea1a197f9e7810f40737299e4bc448a416d3b7c1ec7dca4308529145d4",
    ],
  },
  {
    edition: "VLLA-6", label: /\bvlla\s*6\b/,
    sourceDigests: [
      "5acae2f4d53208fa06ba56b9fcb4f8b1fa3bdf385ae6b723c572984b3f5f6b91",
    ],
  },
  {
    edition: "CL-12", label: /\bcl\s*12\b/,
    sourceDigests: [
      "ab7b40d2bb2d60d3c12fcc1955e0d0a9b928cd3d7246c99217c388ff0471057c",
    ],
  },
]
export function heldDecemberEdition(sha256: string, labels: readonly string[]): string | undefined {
  const source = heldEditions.find(entry => entry.sourceDigests.includes(sha256))
  if (source) return source.edition
  const normalized = labels.map(label => label.toLowerCase().replace(/[^a-z0-9]+/g, " "))
  return heldEditions.find(entry => normalized.some(label => entry.label.test(label)))?.edition
}
