import { createMetadata, createPage } from '../../lib/tree'
import { getPage } from '../../lib/strategies/pass-metadata'

export const generateMetadata = createMetadata(getPage)
export default createPage('pass-metadata', getPage)
