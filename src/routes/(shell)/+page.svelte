<script lang="ts">
  import ErrorNotice from "$lib/components/ui/ErrorNotice.svelte";
  import OgMeta from "$lib/components/mado/OgMeta.svelte";
  import { page } from "$app/state";
  import LandingContent from "$lib/components/mado/LandingContent.svelte";
  import { CATCHPHRASE } from "$lib/brand.js";
</script>

<svelte:head>
  <title>Mado - {CATCHPHRASE}</title>
  <meta name="description" content={CATCHPHRASE} />
</svelte:head>

<OgMeta title="Mado" description={CATCHPHRASE} url={`${page.url.origin}/`} image={`${page.url.origin}/og/site`} />

{#if page.url.searchParams.has("login_error")}
  <div data-suisou="container" class="error">
    <ErrorNotice>ログインできませんでした。もう一度お試しください。</ErrorNotice>
  </div>
{/if}

<LandingContent />

<style>
  .error {
    padding: var(--suisou-space-4) var(--suisou-space-3) 0;
  }
</style>
