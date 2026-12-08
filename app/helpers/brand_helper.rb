# The app wears one palette (CLAUDE.md, Design System): one pair of fonts, and
# the pale sky at the top of every page for the browser's own chrome and the
# installed app's splash.
module BrandHelper
  FONT_URL = "https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@700;800;900&family=Inter:wght@300;400;500;600;700&display=swap".freeze
  META_COLOR = "#E8F6FF".freeze

  def brand_font_url = FONT_URL

  def brand_meta_color = META_COLOR
end
