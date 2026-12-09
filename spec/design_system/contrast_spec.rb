require "rails_helper"

# The contract every color scheme meets, measured from the values in
# app/assets/tailwind/scheme.css. Copy reads at 4.5:1 and outlines, focus rings
# and progress at 3:1 (WCAG 1.4.3 and 1.4.11). Change the scheme, run this, and
# each failing example names the pair and its ratio.
RSpec.describe "Design system contrast" do
  copy_ratio = 4.5
  mark_ratio = 3.0
  grounds = %w[surface canvas raised]
  fills = %w[primary primary-hover primary-strong interactive success warning danger danger-hover media
    decor-1 decor-2 decor-3 decor-4 decor-5]

  let(:scheme) { DesignSystem::SchemeTokens.load }

  def ratio(front, back) = scheme.color("--#{front}").contrast(scheme.color("--#{back}"))

  def expect_contrast(front, back, at_least:)
    measured = ratio(front, back)
    expect(measured).to be >= at_least, "#{front} on #{back}: #{measured.round(2)} < #{at_least}"
  end

  %w[ink muted faint].product(grounds).each do |copy, ground|
    it "sets #{copy} copy on #{ground} at #{copy_ratio}:1" do
      expect_contrast("color-#{copy}", "color-#{ground}", at_least: copy_ratio)
    end
  end

  %w[ink muted].each do |copy|
    it "sets #{copy} copy on raised-strong, a hovered row, at #{copy_ratio}:1" do
      expect_contrast("color-#{copy}", "color-raised-strong", at_least: copy_ratio)
    end
  end

  it "draws faint icons on raised-strong, a pressed row, at #{mark_ratio}:1" do
    expect_contrast("color-faint", "color-raised-strong", at_least: mark_ratio)
  end

  %w[interactive primary-strong success warning danger headline].product(grounds).each do |role, ground|
    it "sets #{role} text on #{ground} at #{copy_ratio}:1" do
      expect_contrast("color-#{role}", "color-#{ground}", at_least: copy_ratio)
    end
  end

  it "sets danger text on danger-soft at #{copy_ratio}:1" do
    expect_contrast("color-danger", "color-danger-soft", at_least: copy_ratio)
  end

  fills.each do |fill|
    label = "on-#{fill.delete_suffix("-hover")}"

    it "labels #{fill} with #{label} at #{copy_ratio}:1" do
      expect_contrast("color-#{label}", "color-#{fill}", at_least: copy_ratio)
    end
  end

  %w[line-strong interactive].each do |mark|
    it "draws #{mark} outlines on surface at #{mark_ratio}:1" do
      expect_contrast("color-#{mark}", "color-surface", at_least: mark_ratio)
    end
  end

  describe "on the raised panel" do
    %w[ink muted].each do |copy|
      it "sets #{copy} copy on every --panel stop at #{copy_ratio}:1" do
        scheme.colors_in("--panel").each.with_index(1) do |stop, number|
          measured = scheme.color("--color-#{copy}").contrast(stop)
          expect(measured).to be >= copy_ratio, "#{copy} on panel stop #{number}: #{measured.round(2)} < #{copy_ratio}"
        end
      end
    end
  end

  describe "under the hero backdrop" do
    def expect_on_every_stop(front, at_least:)
      scheme.colors_in("--backdrop-hero").each.with_index(1) do |stop, number|
        measured = scheme.color("--#{front}").contrast(stop)
        expect(measured).to be >= at_least, "#{front} on hero stop #{number}: #{measured.round(2)} < #{at_least}"
      end
    end

    it "sets ink copy on every stop at #{copy_ratio}:1" do
      expect_on_every_stop("color-ink", at_least: copy_ratio)
    end

    it "draws focus and progress (hero-interactive) on every stop at #{mark_ratio}:1" do
      expect_on_every_stop("hero-interactive", at_least: mark_ratio)
    end
  end
end
