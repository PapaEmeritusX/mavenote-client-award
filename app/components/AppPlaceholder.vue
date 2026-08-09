<script setup lang="ts">
defineProps<{ title: string }>()
</script>

<template>
  <section class="screen-center flex flex-col items-center justify-center gap-2 text-center">
    <h1 class="text-base font-medium text-fg">{{ title }}</h1>
    <p class="text-sm text-fg-muted">{{ $t('placeholder.notBuilt') }}</p>
  </section>
</template>
