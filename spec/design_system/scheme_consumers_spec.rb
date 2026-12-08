require "rails_helper"

# Code outside the stylesheets reads the scheme too: scripts read its custom
# properties at runtime, and the page head repeats its chrome color and fonts,
# which HTML can't take from CSS. Each must agree with scheme.css.
RSpec.describe "Design system scheme consumers" do
  let(:scheme) { DesignSystem::SchemeTokens.load }

  def first_family(name) = scheme.value(name)[/"([^"]+)"/, 1]

  it "defines every custom property a script reads" do
    read = Dir.glob(Rails.root.join("app/javascript/**/*.js")).flat_map { File.read(it).scan(/getPropertyValue\("(--[\w-]+)"\)/) }.flatten
    expect(read.uniq.reject { scheme.declares?(it) }).to be_empty
  end

  it "defines every color role the plain stylesheets read" do
    read = Dir.glob(Rails.root.join("app/assets/stylesheets/*.css")).flat_map { File.read(it).scan(/var\((--color-[\w-]+)\)/) }.flatten
    expect(read.uniq.reject { scheme.declares?(it) }).to be_empty
  end

  it "colors the browser chrome with the scheme's --brand-chrome" do
    expect(BrandHelper::META_COLOR.downcase).to eq(scheme.value("--brand-chrome").downcase)
  end

  %w[--font-display --font-body].each do |font|
    it "loads the #{font} family from the font stylesheet" do
      expect(BrandHelper::FONT_URL).to include("family=#{first_family(font).tr(" ", "+")}:")
    end
  end
end
