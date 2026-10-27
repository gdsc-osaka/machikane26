export type InfoRow = {
  key: string;
  value: string;
};

export type ObservationPoint = {
  name: string;
  label: string;
  state: string;
  color: string;
  angle: string;
};

export type ScreenMeta = {
  slug: string;
  title: string;
  description: string[];
  tag?: string;
  eyebrow?: string;
};
