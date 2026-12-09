# The page head's copy of the color scheme (app/assets/tailwind/scheme.css),
# which HTML can't read from CSS: the font stylesheet for its --font-display
# and --font-body, and its --brand-chrome for the browser's own chrome and the
# installed app's splash. spec/design_system/scheme_consumers_spec.rb fails
# when these drift from the scheme.
module BrandHelper
  FONT_URL = "https://fonts.googleapis.com/css2?family=Barlow+Condensed:wght@400;500;600;700;800&family=Figtree:wght@300;400;500;600;700;800&display=swap".freeze
  META_COLOR = "#0a0a1a".freeze

  def brand_font_url = FONT_URL

  def brand_meta_color = META_COLOR
end
