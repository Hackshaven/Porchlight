/** A page without the switch between light and dark: the one form that everyone has, whatever they may do. */
export const withoutSwitch = (html: string): string => html.replace(/<(?:div|details) class="lightswitch">[\s\S]*?<\/form>/g, '');
