export type Product = {
  rank: number;
  name: string;
  price: string;
  priceValue: number;
  shop: string;
  review: string;
  features: string;
  affiliateUrl: string;
  imageUrl: string | null;
  images?: string[];
  itemCode: string;
};

export type Scores = { hook: number; clarity: number; trust: number; click: number; spam: number };

export type Item = { product: Product; x: string; threads: string; scores: Scores };

export type HistoryEntry = {
  id: string;
  time: string;
  rank: number;
  name: string;
  platform: "x" | "threads";
  url: string;
};

export type ConnStatus = {
  rakuten: boolean;
  openai: boolean;
  gemini: boolean;
  buffer: boolean;
  x: boolean;
  threads: boolean;
  xUsername: string | null;
  threadsUsername: string | null;
};
