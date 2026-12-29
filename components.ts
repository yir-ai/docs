import { defineComponents } from 'blume'
import Breadcrumbs from './components/Breadcrumbs.astro'
import ReportError from './components/ReportError.astro'
import SiteFooter from './components/SiteFooter.astro'
import SiteHeader from './components/SiteHeader.astro'
import SiteSidebar from './components/SiteSidebar.astro'

export default defineComponents({
  layout: {
    Breadcrumbs,
    Footer: SiteFooter,
    Header: SiteHeader,
    PageFooter: ReportError,
    Sidebar: SiteSidebar,
  },
})
