# The color scheme's tokens: every custom property app/assets/tailwind/scheme.css
# declares, with var() references resolved, so specs can measure and check them.
module DesignSystem
  class SchemeTokens
    PATH = Rails.root.join("app/assets/tailwind/scheme.css")
    DECLARATION = /(--[\w-]+)\s*:\s*([^;]+);/
    COLOR_LITERAL = /#\h{3,6}\b|oklch\([^)]*\)/

    def self.load = new(File.read(PATH))

    def initialize(css)
      @declarations = css.gsub(%r{/\*.*?\*/}m, "").scan(DECLARATION).to_h
    end

    def declares?(name) = declarations.key?(name)

    def value(name)
      raw = declarations.fetch(name) { raise KeyError, "scheme.css declares no #{name}" }
      raw.gsub(/var\((--[\w-]+)\)/) { value($1) }.strip
    end

    def color(name) = Color.parse(value(name))

    def colors_in(name) = value(name).scan(COLOR_LITERAL).map { Color.parse(it) }

    # The names after --color-, which are the color utilities' names
    def color_roles = declarations.keys.grep(/\A--color-/).map { it.delete_prefix("--color-") }

    private

    attr_reader :declarations
  end
end
