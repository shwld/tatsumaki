/** 提供者が公開する料金の案内。本体は中身を解釈せずに表示する。 */
export type PlanOffering = {
  heading: string;
  plans: { label: string; price: string }[];
  notes: string[];
  link: { text: string; url: string };
};
