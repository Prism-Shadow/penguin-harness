// A list at the left and the chosen thing at the right; on a phone one of the two, with a way back.
// Take it where people go through many things and read each: recipes, messages, contacts, notes.
// Copy it with cp, then change the copy. It goes into a `PageFrame`, which gives it its margin.
// Replace `Recipe`, KINDS, what the right side shows and TEXT; delete `Example`.
// Long names and long texts: kit/flows/long-content.md.
import { useState } from "react";
import { CakeSliceIcon, CircleAlertIcon, SaladIcon, SoupIcon } from "lucide-react";
// prettier-ignore
import {
  Alert, AlertAction, AlertTitle, Badge, Button, Empty, EmptyHeader, EmptyMedia, EmptyTitle,
  IconTile, kindColorsOf, ListDetail, ListDetailBack, ListDetailContent, ListDetailList,
  PageHeader, PageHeaderContent, PageHeaderDescription, PageHeaderTitle, Section, SectionContent,
  SectionHeader, SectionTitle, SidebarMenu, SidebarMenuButton, SidebarMenuItem, Skeleton,
  useKitLocale, type KitLocale,
} from "@prismshadow/penguin-kit";

const KINDS = { starter: SaladIcon, main: SoupIcon, dessert: CakeSliceIcon };
const colors = kindColorsOf(Object.keys(KINDS));
type Recipe = {
  id: string;
  name: string;
  kind: keyof typeof KINDS;
  minutes: number;
  needs: string[];
  text: string;
};

const en = {
  recipes: "Recipes",
  kinds: { starter: "Starter", main: "Main course", dessert: "Dessert" },
  minutes: (count: number) => `${count} min`,
  needs: "Ingredients",
  how: "Preparation",
  empty: "No recipes yet",
  loadFailed: "The recipes couldn’t be loaded",
  again: "Try again",
};
const TEXT: Record<KitLocale, typeof en> = {
  en,
  zh: {
    recipes: "菜谱",
    kinds: { starter: "前菜", main: "主菜", dessert: "甜点" },
    minutes: (count) => `${count} 分钟`,
    needs: "食材",
    how: "做法",
    empty: "还没有菜谱",
    loadFailed: "菜谱加载失败",
    again: "重试",
  },
};

type Props = {
  /** `null` while they load. */
  recipes: Recipe[] | null;
  failed?: boolean;
  again: () => void;
};

export function RecipeBook({ recipes, failed, again }: Props) {
  const t = TEXT[useKitLocale()];
  const [chosen, setChosen] = useState("");
  // On a narrow page: whether the chosen one shows, instead of the list.
  const [open, setOpen] = useState(false);

  if (!recipes)
    return failed ? (
      <Alert variant="destructive">
        <CircleAlertIcon />
        <AlertTitle>{t.loadFailed}</AlertTitle>
        <AlertAction>
          <Button variant="outline" size="sm" onClick={again}>
            {t.again}
          </Button>
        </AlertAction>
      </Alert>
    ) : (
      <div
        aria-busy="true"
        className="flex max-w-52 animate-in flex-col gap-4 fade-in [animation-delay:1s] [animation-fill-mode:backwards]"
      >
        {[1, 2, 3, 4].map((row) => (
          <Skeleton key={row} className="h-10 w-full" />
        ))}
      </div>
    );
  // The first one, until somebody chooses, and when the chosen one is gone.
  const recipe = recipes.find((one) => one.id === chosen) ?? recipes[0];
  if (!recipe)
    return (
      <Empty>
        <EmptyHeader>
          <EmptyMedia variant="icon" color="blue">
            <SoupIcon />
          </EmptyMedia>
          <EmptyTitle>{t.empty}</EmptyTitle>
        </EmptyHeader>
      </Empty>
    );

  return (
    <ListDetail open={open} onOpenChange={setOpen}>
      <ListDetailList aria-label={t.recipes}>
        <SidebarMenu>
          {recipes.map((one) => {
            const Icon = KINDS[one.kind];
            return (
              <SidebarMenuItem key={one.id}>
                <SidebarMenuButton
                  size="lg"
                  isActive={one === recipe}
                  aria-current={one === recipe || undefined}
                  onClick={() => {
                    setChosen(one.id);
                    setOpen(true);
                  }}
                >
                  <IconTile size={28} color={colors.get(one.kind)}>
                    <Icon />
                  </IconTile>
                  <span className="min-w-0 flex-1 truncate">{one.name}</span>
                  <span
                    className={`shrink-0 text-xs tabular-nums ${one === recipe ? "" : "text-muted-foreground"}`}
                  >
                    {t.minutes(one.minutes)}
                  </span>
                </SidebarMenuButton>
              </SidebarMenuItem>
            );
          })}
        </SidebarMenu>
      </ListDetailList>
      <ListDetailContent>
        <ListDetailBack>{t.recipes}</ListDetailBack>
        <article className="flex flex-col gap-8">
          <PageHeader>
            <PageHeaderContent>
              <PageHeaderTitle>{recipe.name}</PageHeaderTitle>
              <PageHeaderDescription render={<div />} className="flex flex-wrap items-center gap-2">
                <Badge color={colors.get(recipe.kind)}>{t.kinds[recipe.kind]}</Badge>
                {t.minutes(recipe.minutes)}
              </PageHeaderDescription>
            </PageHeaderContent>
          </PageHeader>
          <Section>
            <SectionHeader>
              <SectionTitle>{t.needs}</SectionTitle>
            </SectionHeader>
            <SectionContent>
              <ul className="grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                {recipe.needs.map((need) => (
                  <li key={need}>{need}</li>
                ))}
              </ul>
            </SectionContent>
          </Section>
          <Section>
            <SectionHeader>
              <SectionTitle>{t.how}</SectionTitle>
            </SectionHeader>
            <SectionContent>
              <p className="max-w-prose text-sm leading-6 whitespace-pre-wrap wrap-anywhere">
                {recipe.text}
              </p>
            </SectionContent>
          </Section>
        </article>
      </ListDetailContent>
    </ListDetail>
  );
}

// Example data. Your page passes what its handler has.
const text = {
  en: "Cut the vegetables small and fry them gently until they are soft.\n\nAdd the rest and let it simmer without a lid. Taste it, and serve it warm.",
  zh: "蔬菜切小块，小火慢慢炒软。\n\n加入其余食材，不盖锅盖煮一会儿。尝一下味道，趁热上桌。",
};
export function Example(props: Partial<Props>) {
  const locale = useKitLocale();
  const zh = locale === "zh";
  const needs = zh
    ? ["番茄 6 个", "洋葱 1 个", "橄榄油 2 勺", "罗勒 1 把"]
    : ["6 tomatoes", "1 onion", "2 spoons of olive oil", "A handful of basil"];
  // prettier-ignore
  const recipes: Recipe[] = [
    { id: "1", name: zh ? "番茄汤" : "Tomato soup", kind: "main", minutes: 35, needs, text: text[locale] },
    { id: "2", name: zh ? "黄瓜沙拉" : "Cucumber salad", kind: "starter", minutes: 10, needs: needs.slice(1), text: text[locale] },
    { id: "3", name: zh ? "焗烤千层面" : "Baked lasagne", kind: "main", minutes: 80, needs, text: text[locale] },
    { id: "4", name: zh ? "苹果派" : "Apple pie", kind: "dessert", minutes: 60, needs: needs.slice(2), text: text[locale] },
  ];
  return <RecipeBook recipes={recipes} again={() => {}} {...props} />;
}
