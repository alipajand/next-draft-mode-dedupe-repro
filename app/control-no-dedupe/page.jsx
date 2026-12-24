import { createPage } from '../../lib/tree'
import { getPage } from '../../lib/strategies/control-no-dedupe'

export default createPage('control-no-dedupe', getPage)
