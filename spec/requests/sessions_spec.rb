require "rails_helper"

RSpec.describe "Sessions", type: :request do
  let(:user) { create(:user) }

  describe "POST /session" do
    context "with a refused password" do
      it "shows the error once" do
        post session_path, params: {email_address: user.email_address, password: "wrong-password"}

        expect(response).to redirect_to(new_session_path)

        get new_session_path

        expect(response).to have_http_status(:ok)
        expect(response.body.scan("Try another email address or password.").count).to eq(1)
      end
    end

    context "with a valid password" do
      it "signs the user in" do
        post session_path, params: {email_address: user.email_address, password: user.password}

        expect(response).to have_http_status(:see_other)
      end
    end

    context "after a password reset request" do
      it "shows the notice once" do
        post passwords_path, params: {email_address: user.email_address}

        expect(response).to redirect_to(new_session_path)

        get new_session_path

        expect(response).to have_http_status(:ok)
        expect(response.body.scan("Password reset instructions sent").count).to eq(1)
      end
    end
  end
end
