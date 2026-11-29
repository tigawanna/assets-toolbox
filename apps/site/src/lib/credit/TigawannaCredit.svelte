<script lang="ts">
  import { onMount } from "svelte";
  import { defineCreditElement } from "./element.mjs";
  import { renderCreditHTML, resolveProps, type CreditProps } from "./html.mjs";

  let {
    position = "bottom-right",
    label,
    defaultOpen = false,
    surface = "auto",
  }: CreditProps = $props();

  const titleId = `tigawanna-credit-${Math.random().toString(36).slice(2, 9)}`;
  const html = $derived(
    renderCreditHTML({ ...resolveProps({ position, label, defaultOpen, surface }), titleId }),
  );

  onMount(() => defineCreditElement());
</script>

<tigawanna-credit
  {position}
  {label}
  default-open={defaultOpen ? "" : undefined}
  {surface}
  data-tigawanna-credit=""
  data-credit-title-id={titleId}
  data-test="tigawanna-credit"
>
  {@html html}
</tigawanna-credit>
