/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./app/**/*.{ts,tsx}'],
  // "class" lets the page pick light/dark itself (the theme switcher sets
  // .dark on <html>); with no class set it stays light.
  darkMode: 'class',
  theme: {
    extend: {},
  },
  plugins: [],
};
