<script setup lang="ts">
import { withBase } from 'vitepress';
import DefaultTheme from 'vitepress/theme';

const { Layout } = DefaultTheme;
</script>

<template>
  <Layout>
    <!-- The logo is a wide banner, so it sits above the title at full width
         instead of in the square image slot beside it. -->
    <template #home-hero-before>
      <div class="hero-banner">
        <img
          class="light-only"
          :src="withBase('/logo-light.png')"
          alt="Active Directory"
        />
        <img
          class="dark-only"
          :src="withBase('/logo.png')"
          alt="Active Directory"
        />
      </div>
    </template>
  </Layout>
</template>
